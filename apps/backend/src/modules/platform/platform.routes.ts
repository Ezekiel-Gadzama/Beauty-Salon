import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { ModerationStatus, Prisma, SubscriptionPlan, TenantStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import { AppError } from "../../common/errors.js";
import type { Env } from "../../config/env.js";
import { JWT_VERIFY_HS256, signOptionsPlatform } from "../../common/jwt-algorithms.js";

function platformGuard(env: Env) {
  return asyncHandler(async (req, _res, next) => {
    if (process.env.PLATFORM_ADMIN_ENABLED !== "true") {
      throw new AppError(503, "Platform admin disabled", "PLATFORM_DISABLED");
    }
    if (!env.PLATFORM_JWT_SECRET) {
      throw new AppError(503, "PLATFORM_JWT_SECRET not set", "PLATFORM_MISCONFIGURED");
    }
    const h = req.headers.authorization;
    if (!h?.startsWith("Bearer ")) {
      throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
    }
    const token = h.slice(7);
    const payload = jwt.verify(token, env.PLATFORM_JWT_SECRET, JWT_VERIFY_HS256) as {
      sub: string;
      typ?: string;
    };
    if (payload.typ !== "platform") {
      throw new AppError(403, "Invalid token", "FORBIDDEN");
    }
    const op = await prisma.platformOperator.findUnique({ where: { id: payload.sub } });
    if (!op) {
      throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
    }
    req.platformOperator = { id: op.id, email: op.email };
    next();
  });
}

export function createPlatformRouter(env: Env): Router {
  const r = Router();

  r.post(
    "/auth/login",
    asyncHandler(async (req, res) => {
      if (process.env.PLATFORM_ADMIN_ENABLED !== "true") {
        throw new AppError(503, "Platform admin disabled", "PLATFORM_DISABLED");
      }
      if (!env.PLATFORM_JWT_SECRET) {
        throw new AppError(503, "PLATFORM_JWT_SECRET not set", "PLATFORM_MISCONFIGURED");
      }
      const body = z
        .object({
          email: z.string().email(),
          password: z.string().min(8),
        })
        .parse(req.body);
      const op = await prisma.platformOperator.findUnique({
        where: { email: body.email.toLowerCase() },
      });
      if (!op || !(await bcrypt.compare(body.password, op.passwordHash))) {
        throw new AppError(401, "Invalid credentials", "UNAUTHORIZED");
      }
      const token = jwt.sign(
        { sub: op.id, typ: "platform" },
        env.PLATFORM_JWT_SECRET,
        signOptionsPlatform("8h")
      );
      res.json({ accessToken: token, operator: { id: op.id, email: op.email } });
    })
  );

  const guard = platformGuard(env);

  r.get(
    "/tenants",
    guard,
    asyncHandler(async (_req, res) => {
      const tenants = await prisma.tenant.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          name: true,
          slug: true,
          status: true,
          subscriptionPlan: true,
          createdAt: true,
        },
        take: 500,
      });
      res.json({ tenants });
    })
  );

  r.patch(
    "/tenants/:tenantId",
    guard,
    asyncHandler(async (req, res) => {
      if (!req.platformOperator) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = z
        .object({
          status: z.nativeEnum(TenantStatus),
        })
        .parse(req.body);
      const updated = await prisma.tenant.update({
        where: { id: req.params.tenantId },
        data: { status: body.status },
      });
      await prisma.auditLog.create({
        data: {
          actorType: "PLATFORM",
          actorId: req.platformOperator.id,
          tenantId: updated.id,
          action: "tenant.status",
          entityType: "Tenant",
          entityId: updated.id,
          diffJson: { status: body.status },
        },
      });
      res.json({ tenant: updated });
    })
  );

  r.get(
    "/bi/summary",
    guard,
    asyncHandler(async (_req, res) => {
      const [tenantCount, orderSum] = await Promise.all([
        prisma.tenant.count(),
        prisma.order.aggregate({
          where: { status: "COMPLETED" },
          _sum: { totalAmount: true },
          _count: true,
        }),
      ]);
      res.json({
        tenants: tenantCount,
        completedOrders: orderSum._count,
        revenueTotal: orderSum._sum.totalAmount?.toString() ?? "0",
      });
    })
  );

  const planBody = z.object({
    planKey: z.nativeEnum(SubscriptionPlan),
    name: z.string().min(1).max(120),
    monthlyPrice: z.number().nonnegative(),
    maxStaff: z.number().int().positive(),
    maxBookingsPerMonth: z.number().int().positive(),
    platformCommissionPercent: z.number().min(0).max(100),
    features: z.array(z.string()).optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().optional(),
  });

  r.get(
    "/pricing/plans",
    guard,
    asyncHandler(async (_req, res) => {
      const plans = await prisma.platformPlan.findMany({
        orderBy: [{ sortOrder: "asc" }, { planKey: "asc" }],
      });
      res.json({
        plans: plans.map((p) => ({
          ...p,
          monthlyPrice: p.monthlyPrice.toString(),
          platformCommissionPercent: p.platformCommissionPercent.toString(),
        })),
      });
    })
  );

  r.post(
    "/pricing/plans",
    guard,
    asyncHandler(async (req, res) => {
      if (!req.platformOperator) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = planBody.parse(req.body);
      const row = await prisma.platformPlan.upsert({
        where: { planKey: body.planKey },
        create: {
          planKey: body.planKey,
          name: body.name,
          monthlyPrice: body.monthlyPrice,
          maxStaff: body.maxStaff,
          maxBookingsPerMonth: body.maxBookingsPerMonth,
          platformCommissionPercent: body.platformCommissionPercent,
          features: body.features ?? Prisma.JsonNull,
          active: body.active ?? true,
          sortOrder: body.sortOrder ?? 0,
        },
        update: {
          name: body.name,
          monthlyPrice: body.monthlyPrice,
          maxStaff: body.maxStaff,
          maxBookingsPerMonth: body.maxBookingsPerMonth,
          platformCommissionPercent: body.platformCommissionPercent,
          ...(body.features !== undefined ? { features: body.features } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
          ...(body.sortOrder !== undefined ? { sortOrder: body.sortOrder } : {}),
        },
      });
      await prisma.auditLog.create({
        data: {
          actorType: "PLATFORM",
          actorId: req.platformOperator.id,
          action: "pricing.plan.upsert",
          entityType: "PlatformPlan",
          entityId: row.id,
          diffJson: body as unknown as Prisma.InputJsonValue,
        },
      });
      res.status(201).json({ plan: row });
    })
  );

  r.patch(
    "/pricing/plans/:planKey",
    guard,
    asyncHandler(async (req, res) => {
      if (!req.platformOperator) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const planKey = z.nativeEnum(SubscriptionPlan).parse(req.params.planKey);
      const patch = planBody.partial().omit({ planKey: true }).parse(req.body);
      const row = await prisma.platformPlan.update({
        where: { planKey },
        data: {
          ...(patch.name !== undefined ? { name: patch.name } : {}),
          ...(patch.monthlyPrice !== undefined ? { monthlyPrice: patch.monthlyPrice } : {}),
          ...(patch.maxStaff !== undefined ? { maxStaff: patch.maxStaff } : {}),
          ...(patch.maxBookingsPerMonth !== undefined
            ? { maxBookingsPerMonth: patch.maxBookingsPerMonth }
            : {}),
          ...(patch.platformCommissionPercent !== undefined
            ? { platformCommissionPercent: patch.platformCommissionPercent }
            : {}),
          ...(patch.features !== undefined ? { features: patch.features } : {}),
          ...(patch.active !== undefined ? { active: patch.active } : {}),
          ...(patch.sortOrder !== undefined ? { sortOrder: patch.sortOrder } : {}),
        },
      });
      await prisma.auditLog.create({
        data: {
          actorType: "PLATFORM",
          actorId: req.platformOperator.id,
          action: "pricing.plan.patch",
          entityType: "PlatformPlan",
          entityId: row.id,
          diffJson: patch as unknown as Prisma.InputJsonValue,
        },
      });
      res.json({ plan: row });
    })
  );

  const tenantOverrideBody = z.object({
    platformCommissionPercent: z.number().min(0).max(100).nullable().optional(),
    maxStaff: z.number().int().positive().nullable().optional(),
    maxBookingsPerMonth: z.number().int().positive().nullable().optional(),
    monthlyPriceOverride: z.number().nonnegative().nullable().optional(),
  });

  r.patch(
    "/tenants/:tenantId/plan-override",
    guard,
    asyncHandler(async (req, res) => {
      if (!req.platformOperator) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = tenantOverrideBody.parse(req.body);
      const row = await prisma.tenantPlanOverride.upsert({
        where: { tenantId: req.params.tenantId },
        create: {
          tenantId: req.params.tenantId,
          platformCommissionPercent: body.platformCommissionPercent ?? undefined,
          maxStaff: body.maxStaff ?? undefined,
          maxBookingsPerMonth: body.maxBookingsPerMonth ?? undefined,
          monthlyPriceOverride: body.monthlyPriceOverride ?? undefined,
        },
        update: {
          platformCommissionPercent: body.platformCommissionPercent,
          maxStaff: body.maxStaff,
          maxBookingsPerMonth: body.maxBookingsPerMonth,
          monthlyPriceOverride: body.monthlyPriceOverride,
        },
      });
      await prisma.auditLog.create({
        data: {
          actorType: "PLATFORM",
          actorId: req.platformOperator.id,
          tenantId: req.params.tenantId,
          action: "tenant.plan_override",
          entityType: "TenantPlanOverride",
          entityId: row.id,
          diffJson: body as unknown as Prisma.InputJsonValue,
        },
      });
      res.json({ override: row });
    })
  );

  r.get(
    "/revenue/overview",
    guard,
    asyncHandler(async (_req, res) => {
      const [alloc, byTenant, byMethod] = await Promise.all([
        prisma.revenueAllocation.aggregate({
          _sum: {
            grossAmount: true,
            netSalonRevenue: true,
            platformCut: true,
            paymentMethodFee: true,
            platformRevenue: true,
          },
          _count: true,
        }),
        prisma.revenueAllocation.groupBy({
          by: ["tenantId"],
          _sum: {
            platformRevenue: true,
            grossAmount: true,
          },
        }),
        prisma.$queryRaw<
          { method: string; feeSum: unknown; platformCutSum: unknown }[]
        >`
          SELECT p.method::text AS method,
                 SUM(ra."paymentMethodFee") AS "feeSum",
                 SUM(ra."platformCut") AS "platformCutSum"
          FROM "RevenueAllocation" ra
          JOIN "Payment" p ON p.id = ra."paymentId"
          GROUP BY p.method
        `,
      ]);
      res.json({
        totals: {
          settlements: alloc._count,
          grossRevenue: alloc._sum.grossAmount?.toString() ?? "0",
          netSalonRevenue: alloc._sum.netSalonRevenue?.toString() ?? "0",
          platformCommission: alloc._sum.platformCut?.toString() ?? "0",
          paymentMethodFees: alloc._sum.paymentMethodFee?.toString() ?? "0",
          platformRevenue: alloc._sum.platformRevenue?.toString() ?? "0",
        },
        byTenant: byTenant.map((t) => ({
          tenantId: t.tenantId,
          platformRevenue: t._sum.platformRevenue?.toString() ?? "0",
          grossAmount: t._sum.grossAmount?.toString() ?? "0",
        })),
        byPaymentMethod: byMethod.map((m) => ({
          method: m.method,
          paymentMethodFees: String(m.feeSum ?? 0),
          platformCommission: String(m.platformCutSum ?? 0),
        })),
      });
    })
  );

  r.get(
    "/moderation/flags",
    guard,
    asyncHandler(async (req, res) => {
      const q = z
        .object({
          status: z.nativeEnum(ModerationStatus).optional(),
          take: z.coerce.number().optional(),
        })
        .parse(req.query);
      const rows = await prisma.moderationFlag.findMany({
        where: q.status ? { status: q.status } : undefined,
        orderBy: { createdAt: "desc" },
        take: Math.min(q.take ?? 100, 500),
        include: {
          message: {
            include: {
              conversation: {
                select: { tenantId: true, customerId: true },
              },
            },
          },
        },
      });
      res.json({ flags: rows });
    })
  );

  return r;
}
