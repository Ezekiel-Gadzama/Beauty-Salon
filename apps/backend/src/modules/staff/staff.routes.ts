import { Router } from "express";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { Decimal } from "@prisma/client/runtime/library";
import { Prisma, UserRole as PrismaRole } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import { assertCanAddStaff } from "../../lib/plan-limits.js";
import { parseListQuery } from "../../common/pagination.js";

const createSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  specialization: z.string().max(200).optional().nullable(),
  workingHours: z.record(z.unknown()).optional().nullable(),
});

const patchSchema = z.object({
  specialization: z.string().max(200).optional().nullable(),
  workingHours: z.record(z.unknown()).optional().nullable(),
});

const commissionRuleSchema = z.object({
  serviceId: z.string().cuid().optional().nullable(),
  percentOfService: z.number().min(0).max(100).optional().nullable(),
  fixedAmount: z.number().min(0).optional().nullable(),
});

export function createStaffRouter(authMw: ReturnType<typeof createAuthMiddleware>): Router {
  const r = Router();
  r.use(authMw.requireAuth, requireRole("ADMIN"));

  r.get(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const { take, skip } = parseListQuery(req.query, { defaultTake: 100, maxTake: 200 });
      const rows = await prisma.staff.findMany({
        where: { tenantId: req.user.tenantId },
        include: { user: { select: { email: true, id: true, role: true } } },
        orderBy: { createdAt: "asc" },
        take,
        skip,
      });
      res.json({ staff: rows, take, skip });
    })
  );

  r.post(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = createSchema.parse(req.body);
      await assertCanAddStaff(req.user.tenantId);
      const passwordHash = await bcrypt.hash(body.password, 12);

      const user = await prisma.user.create({
        data: {
          email: body.email.toLowerCase(),
          passwordHash,
          role: PrismaRole.STAFF,
          tenantId: req.user.tenantId,
          staff: {
            create: {
              tenantId: req.user.tenantId,
              specialization: body.specialization,
              workingHours:
                body.workingHours === undefined || body.workingHours === null
                  ? undefined
                  : (body.workingHours as Prisma.InputJsonValue),
            },
          },
        },
        include: { staff: true },
      });

      const s = user.staff;
      if (!s) throw new AppError(500, "Staff profile missing", "INTERNAL");

      res.status(201).json({
        id: s.id,
        userId: user.id,
        email: user.email,
        specialization: s.specialization,
      });
    })
  );

  r.post(
    "/:id/commission-rules",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = commissionRuleSchema.parse(req.body);
      const staff = await prisma.staff.findFirst({
        where: { id: req.params.id, tenantId: req.user.tenantId },
      });
      if (!staff) throw new AppError(404, "Not found", "NOT_FOUND");
      const rule = await prisma.staffCommissionRule.create({
        data: {
          staffId: staff.id,
          serviceId: body.serviceId ?? undefined,
          percentOfService:
            body.percentOfService !== undefined && body.percentOfService !== null
              ? new Decimal(body.percentOfService)
              : undefined,
          fixedAmount:
            body.fixedAmount !== undefined && body.fixedAmount !== null
              ? new Decimal(body.fixedAmount)
              : undefined,
        },
      });
      res.status(201).json(rule);
    })
  );

  r.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = patchSchema.parse(req.body);
      const data: Prisma.StaffUpdateManyMutationInput = {
        specialization: body.specialization,
      };
      if (body.workingHours !== undefined) {
        data.workingHours =
          body.workingHours === null
            ? Prisma.JsonNull
            : (body.workingHours as Prisma.InputJsonValue);
      }
      const u = await prisma.staff.updateMany({
        where: { id: req.params.id, tenantId: req.user.tenantId },
        data,
      });
      if (u.count === 0) throw new AppError(404, "Not found", "NOT_FOUND");
      const row = await prisma.staff.findUniqueOrThrow({
        where: { id: req.params.id },
        include: { user: { select: { email: true } } },
      });
      res.json(row);
    })
  );

  return r;
}
