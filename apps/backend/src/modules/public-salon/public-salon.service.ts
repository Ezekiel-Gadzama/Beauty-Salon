import { AppointmentStatus, UserRole, WaitlistStatus } from "@prisma/client";
import type { Logger } from "pino";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { addMinutes } from "@beauty-salon/utils";
import { prisma } from "../../lib/prisma.js";
import { cacheGetJson, cacheSetJson, publicCacheKey } from "../../lib/public-cache.js";
import { AppError } from "../../common/errors.js";

const META_TTL = 120;
const LIST_TTL = 60;

export class PublicSalonService {
  constructor(private readonly logger: Logger) {}

  async getMeta(slug: string, tenantId: string) {
    const key = publicCacheKey(slug, "meta");
    const hit = await cacheGetJson<Record<string, unknown>>(this.logger, key);
    if (hit) return hit;

    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, slug: true },
    });
    if (!tenant) return null;

    const payload = {
      name: tenant.name,
      slug: tenant.slug,
      title: `${tenant.name} — book online`,
      description: `Book services at ${tenant.name}.`,
    };
    await cacheSetJson(this.logger, key, payload, META_TTL);
    return payload;
  }

  async listServices(slug: string, tenantId: string) {
    const key = publicCacheKey(slug, "services");
    const hit = await cacheGetJson<unknown>(this.logger, key);
    if (hit) return hit;

    const rows = await prisma.service.findMany({
      where: { tenantId, isActive: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        durationMinutes: true,
        price: true,
      },
    });
    const payload = {
      services: rows.map((s) => ({
        ...s,
        price: s.price.toString(),
      })),
    };
    await cacheSetJson(this.logger, key, payload, LIST_TTL);
    return payload;
  }

  async listStaff(slug: string, tenantId: string) {
    const key = publicCacheKey(slug, "staff");
    const hit = await cacheGetJson<unknown>(this.logger, key);
    if (hit) return hit;

    const rows = await prisma.staff.findMany({
      where: { tenantId },
      orderBy: { id: "asc" },
      include: {
        user: { select: { email: true } },
      },
    });
    const payload = {
      staff: rows.map((s) => ({
        id: s.id,
        email: s.user.email,
        specialization: s.specialization,
      })),
    };
    await cacheSetJson(this.logger, key, payload, LIST_TTL);
    return payload;
  }

  /**
   * Returns ISO start times for bookable slots on a given calendar day (UTC date string).
   */
  async getAvailability(args: {
    tenantId: string;
    staffId: string;
    serviceId: string;
    date: string;
  }) {
    const service = await prisma.service.findFirst({
      where: { id: args.serviceId, tenantId: args.tenantId, isActive: true },
    });
    if (!service) return { slots: [] as string[] };

    const staff = await prisma.staff.findFirst({
      where: { id: args.staffId, tenantId: args.tenantId },
    });
    if (!staff) return { slots: [] as string[] };

    const dayStart = new Date(`${args.date}T00:00:00.000Z`);
    const dayEnd = new Date(`${args.date}T23:59:59.999Z`);

    const existing = await prisma.appointment.findMany({
      where: {
        tenantId: args.tenantId,
        staffId: args.staffId,
        status: { not: AppointmentStatus.CANCELLED },
        startTime: { gte: dayStart, lte: dayEnd },
      },
      select: { startTime: true, endTime: true },
    });

    const duration = service.durationMinutes;
    const step = 15;
    const slots: string[] = [];

    let cursor = new Date(dayStart);
    const endOfWork = new Date(dayStart);
    endOfWork.setUTCHours(20, 0, 0, 0);

    while (cursor < endOfWork) {
      const slotEnd = addMinutes(cursor, duration);
      if (slotEnd > endOfWork) break;

      const clash = existing.some(
        (a) => cursor < a.endTime && slotEnd > a.startTime
      );
      if (!clash) {
        slots.push(cursor.toISOString());
      }
      cursor = addMinutes(cursor, step);
    }

    return { slots, durationMinutes: duration };
  }

  async joinWaitlist(
    tenantId: string,
    input: {
      email: string;
      serviceId: string;
      staffId?: string | null;
      preferredWindowStart: Date;
      preferredWindowEnd: Date;
    }
  ) {
    const email = input.email.trim().toLowerCase();
    const service = await prisma.service.findFirst({
      where: { id: input.serviceId, tenantId, isActive: true },
    });
    if (!service) {
      throw new AppError(404, "Service not found", "NOT_FOUND");
    }
    if (input.staffId) {
      const st = await prisma.staff.findFirst({
        where: { id: input.staffId, tenantId },
      });
      if (!st) throw new AppError(404, "Staff not found", "NOT_FOUND");
    }

    const customerId = await prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({
        where: { tenantId_email: { tenantId, email } },
      });
      if (existingUser) {
        if (existingUser.role !== UserRole.CUSTOMER) {
          throw new AppError(409, "Email in use", "CONFLICT");
        }
        const cust = await tx.customer.findUnique({ where: { userId: existingUser.id } });
        if (!cust) throw new AppError(500, "Customer missing", "INTERNAL");
        return cust.id;
      }
      const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          role: UserRole.CUSTOMER,
          tenantId,
          customer: { create: { tenantId } },
        },
        include: { customer: true },
      });
      const c = user.customer;
      if (!c) throw new AppError(500, "Customer create failed", "INTERNAL");
      return c.id;
    });

    const entry = await prisma.appointmentWaitlist.create({
      data: {
        tenantId,
        customerId,
        serviceId: input.serviceId,
        staffId: input.staffId ?? undefined,
        preferredWindowStart: input.preferredWindowStart,
        preferredWindowEnd: input.preferredWindowEnd,
        status: WaitlistStatus.WAITING,
      },
    });

    return { id: entry.id, status: entry.status };
  }
}
