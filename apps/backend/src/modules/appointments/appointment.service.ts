import { AppointmentStatus, Prisma, UserRole } from "@prisma/client";
import type { Logger } from "pino";
import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../common/errors.js";
import { addMinutes } from "@beauty-salon/utils";
import { withTransactionRetry } from "../../common/retry.js";
import { getRedis, withBookingLock } from "../../lib/redis.js";
import type { JwtPayload } from "@beauty-salon/types";
import { assertMonthlyBookingBudget } from "../../lib/plan-limits.js";
import { eventBus } from "../../common/events.js";

type BookInput = {
  customerId: string;
  staffId: string;
  serviceId: string;
  startTime: Date;
};

type GuestBookInput = {
  email: string;
  phone?: string | null;
  staffId: string;
  serviceId: string;
  startTime: Date;
};

export class AppointmentService {
  constructor(private readonly logger: Logger) {}

  async create(tenantId: string, actor: JwtPayload, input: BookInput) {
    if (actor.role === "CUSTOMER") {
      const cust = await prisma.customer.findUnique({
        where: { userId: actor.sub },
      });
      if (!cust || cust.id !== input.customerId) {
        throw new AppError(403, "Cannot book for another customer", "FORBIDDEN");
      }
    }

    const appt = await this.bookAppointment(tenantId, input);
    eventBus.emit("appointment.created", { tenantId, id: appt.id, status: appt.status });
    return appt;
  }

  /**
   * Public guest booking: upserts CUSTOMER user + Customer by email, then books.
   */
  async createGuestBooking(tenantId: string, input: GuestBookInput) {
    const email = input.email.trim().toLowerCase();
    if (!email.includes("@")) {
      throw new AppError(400, "Valid email required", "VALIDATION");
    }

    const customerId = await prisma.$transaction(async (tx) => {
      const existingUser = await tx.user.findUnique({
        where: { tenantId_email: { tenantId, email } },
      });

      if (existingUser) {
        if (existingUser.role !== UserRole.CUSTOMER) {
          throw new AppError(409, "Email already registered for this salon", "CONFLICT");
        }
        const cust = await tx.customer.findUnique({ where: { userId: existingUser.id } });
        if (!cust) {
          throw new AppError(500, "Customer profile missing", "INTERNAL");
        }
        if (input.phone) {
          await tx.customer.update({
            where: { id: cust.id },
            data: { phone: input.phone },
          });
        }
        return cust.id;
      }

      const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 12);
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          role: UserRole.CUSTOMER,
          tenantId,
          customer: {
            create: {
              tenantId,
              phone: input.phone ?? undefined,
            },
          },
        },
        include: { customer: true },
      });
      const c = user.customer;
      if (!c) throw new AppError(500, "Customer create failed", "INTERNAL");
      return c.id;
    });

    const appt = await this.bookAppointment(tenantId, {
      customerId,
      staffId: input.staffId,
      serviceId: input.serviceId,
      startTime: input.startTime,
    });

    eventBus.emit("appointment.created", { tenantId, id: appt.id, status: appt.status });
    return appt;
  }

  private async bookAppointment(tenantId: string, input: BookInput) {
    await assertMonthlyBookingBudget(tenantId);

    const redis = await getRedis(this.logger);
    const startMs = input.startTime.getTime();

    try {
      return await withTransactionRetry(
        () =>
          withBookingLock(redis, input.staffId, startMs, () =>
            prisma.$transaction(
              async (tx) => {
                const service = await tx.service.findFirst({
                  where: { id: input.serviceId, tenantId, isActive: true },
                });
                if (!service) {
                  throw new AppError(404, "Service not found", "NOT_FOUND");
                }

                const staff = await tx.staff.findFirst({
                  where: { id: input.staffId, tenantId },
                });
                if (!staff) {
                  throw new AppError(404, "Staff not found", "NOT_FOUND");
                }

                const customer = await tx.customer.findFirst({
                  where: { id: input.customerId, tenantId },
                });
                if (!customer) {
                  throw new AppError(404, "Customer not found", "NOT_FOUND");
                }

                const endTime = addMinutes(input.startTime, service.durationMinutes);

                const overlap = await tx.appointment.findFirst({
                  where: {
                    tenantId,
                    staffId: input.staffId,
                    status: { not: AppointmentStatus.CANCELLED },
                    AND: [
                      { startTime: { lt: endTime } },
                      { endTime: { gt: input.startTime } },
                    ],
                  },
                });

                if (overlap) {
                  throw new AppError(409, "Time slot unavailable for this staff", "CONFLICT");
                }

                return tx.appointment.create({
                  data: {
                    tenantId,
                    customerId: input.customerId,
                    staffId: input.staffId,
                    serviceId: input.serviceId,
                    startTime: input.startTime,
                    endTime,
                    status: AppointmentStatus.PENDING,
                  },
                  include: {
                    customer: { include: { user: { select: { email: true } } } },
                    staff: { include: { user: { select: { email: true } } } },
                    service: true,
                  },
                });
              },
              { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
            )
          ),
        { maxAttempts: 3, label: "appointment.create" }
      );
    } catch (e) {
      if (e instanceof Error && e.message === "BOOKING_LOCK_BUSY") {
        throw new AppError(409, "Slot is being booked — retry", "LOCK");
      }
      throw e;
    }
  }

  async list(
    tenantId: string,
    actor: JwtPayload,
    q: { staffId?: string; from?: Date; to?: Date; take?: number; skip?: number }
  ) {
    const base: Prisma.AppointmentWhereInput = { tenantId };

    if (actor.role === "CUSTOMER") {
      const cust = await prisma.customer.findUnique({
        where: { userId: actor.sub },
      });
      if (!cust) return [];
      base.customerId = cust.id;
    }

    if (q.staffId) base.staffId = q.staffId;
    if (q.from || q.to) {
      base.startTime = {};
      if (q.from) base.startTime.gte = q.from;
      if (q.to) base.startTime.lte = q.to;
    }

    const take = Math.min(q.take ?? 50, 200);
    const skip = q.skip ?? 0;
    return prisma.appointment.findMany({
      where: base,
      orderBy: { startTime: "asc" },
      include: {
        customer: { include: { user: { select: { email: true } } } },
        staff: { include: { user: { select: { email: true } } } },
        service: true,
      },
      take,
      skip,
    });
  }

  async patch(
    tenantId: string,
    id: string,
    actor: JwtPayload,
    input: { status?: AppointmentStatus; startTime?: Date }
  ) {
    const existing = await prisma.appointment.findFirst({
      where: { id, tenantId },
      include: { service: true },
    });
    if (!existing) {
      throw new AppError(404, "Appointment not found", "NOT_FOUND");
    }

    if (actor.role === "CUSTOMER") {
      const cust = await prisma.customer.findUnique({
        where: { userId: actor.sub },
      });
      if (!cust || existing.customerId !== cust.id) {
        throw new AppError(403, "Forbidden", "FORBIDDEN");
      }
      if (input.status && input.status !== AppointmentStatus.CANCELLED) {
        throw new AppError(403, "Customers can only cancel", "FORBIDDEN");
      }
      if (input.startTime) {
        throw new AppError(403, "Cannot reschedule via API (contact salon)", "FORBIDDEN");
      }
    }

    const redis = await getRedis(this.logger);
    const lockMs = input.startTime?.getTime() ?? existing.startTime.getTime();

    try {
      const updated = await withTransactionRetry(
        () =>
          withBookingLock(redis, existing.staffId, lockMs, () =>
            prisma.$transaction(
              async (tx) => {
                let startTime = existing.startTime;
                let endTime = existing.endTime;

                if (input.startTime) {
                  startTime = input.startTime;
                  endTime = addMinutes(startTime, existing.service.durationMinutes);

                  const overlap = await tx.appointment.findFirst({
                    where: {
                      tenantId,
                      staffId: existing.staffId,
                      id: { not: id },
                      status: { not: AppointmentStatus.CANCELLED },
                      AND: [
                        { startTime: { lt: endTime } },
                        { endTime: { gt: startTime } },
                      ],
                    },
                  });
                  if (overlap) {
                    throw new AppError(409, "Time slot conflict", "CONFLICT");
                  }
                }

                return tx.appointment.update({
                  where: { id },
                  data: {
                    status: input.status,
                    ...(input.startTime ? { startTime, endTime } : {}),
                  },
                  include: {
                    customer: { include: { user: { select: { email: true } } } },
                    staff: { include: { user: { select: { email: true } } } },
                    service: true,
                  },
                });
              },
              { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
            )
          ),
        { maxAttempts: 3, label: "appointment.patch" }
      );

      eventBus.emit("appointment.updated", {
        tenantId,
        id: updated.id,
        status: updated.status,
      });
      if (updated.status === AppointmentStatus.COMPLETED) {
        eventBus.emit("appointment.completed", {
          tenantId,
          appointmentId: updated.id,
        });
      }
      return updated;
    } catch (e) {
      if (e instanceof Error && e.message === "BOOKING_LOCK_BUSY") {
        throw new AppError(409, "Slot is locked — retry", "LOCK");
      }
      throw e;
    }
  }
}
