import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { requirePlan } from "../../middlewares/subscription.js";
import { AppError } from "../../common/errors.js";

export function createReportRouter(authMw: ReturnType<typeof createAuthMiddleware>): Router {
  const r = Router();
  r.use(authMw.requireAuth, requireRole("ADMIN", "STAFF"));

  r.get(
    "/revenue",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = z
        .object({
          from: z.string().datetime().optional(),
          to: z.string().datetime().optional(),
        })
        .parse(req.query);

      const from = q.from ? new Date(q.from) : new Date(0);
      const to = q.to ? new Date(q.to) : new Date();

      const rows = await prisma.$queryRaw<
        { day: Date; revenue: unknown }[]
      >`
        SELECT date_trunc('day', "createdAt") AS day,
               SUM("totalAmount") AS revenue
        FROM "Order"
        WHERE "tenantId" = ${req.user.tenantId}
          AND "status" = 'COMPLETED'
          AND "createdAt" >= ${from}
          AND "createdAt" <= ${to}
        GROUP BY 1
        ORDER BY 1 ASC
      `;

      res.json({
        revenue: rows.map((r) => ({
          day: r.day,
          revenue: String(r.revenue ?? 0),
        })),
      });
    })
  );

  r.get(
    "/daily",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = z
        .object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
        .parse(req.query);

      const start = new Date(`${q.date}T00:00:00.000Z`);
      const end = new Date(`${q.date}T23:59:59.999Z`);

      const [orders, appointments] = await Promise.all([
        prisma.order.aggregate({
          where: {
            tenantId: req.user.tenantId,
            status: "COMPLETED",
            createdAt: { gte: start, lte: end },
          },
          _sum: { totalAmount: true },
          _count: true,
        }),
        prisma.appointment.count({
          where: {
            tenantId: req.user.tenantId,
            startTime: { gte: start, lte: end },
          },
        }),
      ]);

      res.json({
        date: q.date,
        orderCount: orders._count,
        revenue: orders._sum.totalAmount?.toString() ?? "0",
        appointmentCount: appointments,
      });
    })
  );

  const rangeQuery = z.object({
    from: z.string().datetime(),
    to: z.string().datetime(),
  });

  r.get(
    "/profit",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = rangeQuery.parse(req.query);
      const from = new Date(q.from);
      const to = new Date(q.to);

      const rows = await prisma.$queryRaw<
        { period: Date; revenue: unknown; cogs: unknown }[]
      >`
        SELECT date_trunc('day', o."createdAt") AS period,
               SUM(o."totalAmount") AS revenue,
               SUM(oi.quantity * COALESCE(p.cost, 0)) AS cogs
        FROM "Order" o
        JOIN "OrderItem" oi ON oi."orderId" = o.id
        JOIN "Product" p ON p.id = oi."productId"
        WHERE o."tenantId" = ${req.user.tenantId}
          AND o."status" = 'COMPLETED'
          AND o."createdAt" >= ${from}
          AND o."createdAt" <= ${to}
        GROUP BY 1
        ORDER BY 1 ASC
      `;

      res.json({
        profit: rows.map((row) => ({
          period: row.period,
          revenue: String(row.revenue ?? 0),
          cogs: String(row.cogs ?? 0),
          net: String(Number(row.revenue ?? 0) - Number(row.cogs ?? 0)),
        })),
      });
    })
  );

  r.get(
    "/top-services",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = rangeQuery.parse(req.query);
      const from = new Date(q.from);
      const to = new Date(q.to);

      const rows = await prisma.$queryRaw<
        { serviceId: string; name: string; bookings: bigint; revenue: unknown }[]
      >`
        SELECT s.id AS "serviceId", s.name,
               COUNT(a.id)::bigint AS bookings,
               SUM(s.price) AS revenue
        FROM "Appointment" a
        JOIN "Service" s ON s.id = a."serviceId"
        WHERE a."tenantId" = ${req.user.tenantId}
          AND a."status" IN ('COMPLETED','CONFIRMED')
          AND a."startTime" >= ${from}
          AND a."startTime" <= ${to}
        GROUP BY s.id, s.name
        ORDER BY revenue DESC NULLS LAST
        LIMIT 20
      `;

      res.json({
        services: rows.map((r) => ({
          serviceId: r.serviceId,
          name: r.name,
          bookings: Number(r.bookings),
          revenue: String(r.revenue ?? 0),
        })),
      });
    })
  );

  r.get(
    "/top-staff",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = rangeQuery.parse(req.query);
      const from = new Date(q.from);
      const to = new Date(q.to);

      const rows = await prisma.$queryRaw<
        { staffId: string; email: string; appointments: bigint; revenue: unknown }[]
      >`
        SELECT st.id AS "staffId", u.email,
               COUNT(a.id)::bigint AS appointments,
               SUM(s.price) AS revenue
        FROM "Appointment" a
        JOIN "Staff" st ON st.id = a."staffId"
        JOIN "User" u ON u.id = st."userId"
        JOIN "Service" s ON s.id = a."serviceId"
        WHERE a."tenantId" = ${req.user.tenantId}
          AND a."status" IN ('COMPLETED','CONFIRMED')
          AND a."startTime" >= ${from}
          AND a."startTime" <= ${to}
        GROUP BY st.id, u.email
        ORDER BY revenue DESC NULLS LAST
        LIMIT 20
      `;

      res.json({
        staff: rows.map((r) => ({
          staffId: r.staffId,
          email: r.email,
          appointments: Number(r.appointments),
          revenue: String(r.revenue ?? 0),
        })),
      });
    })
  );

  r.get(
    "/repeat-customers",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = rangeQuery.parse(req.query);
      const from = new Date(q.from);
      const to = new Date(q.to);

      const rows = await prisma.$queryRaw<{ customerId: string; visits: bigint }[]>`
        SELECT a."customerId", COUNT(*)::bigint AS visits
        FROM "Appointment" a
        WHERE a."tenantId" = ${req.user.tenantId}
          AND a."startTime" >= ${from}
          AND a."startTime" <= ${to}
        GROUP BY a."customerId"
        HAVING COUNT(*) > 1
        ORDER BY visits DESC
        LIMIT 50
      `;

      res.json({
        repeatCustomers: rows.map((r) => ({
          customerId: r.customerId,
          visits: Number(r.visits),
        })),
      });
    })
  );

  r.get(
    "/staff-earnings",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = rangeQuery.parse(req.query);
      const from = new Date(q.from);
      const to = new Date(q.to);

      const rows = await prisma.$queryRaw<
        { staffId: string; email: string; total: unknown }[]
      >`
        SELECT l."staffId", u.email, SUM(l.amount) AS total
        FROM "StaffCommissionLedger" l
        JOIN "Staff" s ON s.id = l."staffId"
        JOIN "User" u ON u.id = s."userId"
        WHERE s."tenantId" = ${req.user.tenantId}
          AND l."createdAt" >= ${from}
          AND l."createdAt" <= ${to}
        GROUP BY l."staffId", u.email
        ORDER BY total DESC
      `;

      res.json({
        earnings: rows.map((r) => ({
          staffId: r.staffId,
          email: r.email,
          total: String(r.total ?? 0),
        })),
      });
    })
  );

  r.get(
    "/peak-hours",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = rangeQuery.parse(req.query);
      const from = new Date(q.from);
      const to = new Date(q.to);

      const rows = await prisma.$queryRaw<{ hour: number; cnt: bigint }[]>`
        SELECT EXTRACT(HOUR FROM a."startTime" AT TIME ZONE 'UTC')::int AS hour,
               COUNT(*)::bigint AS cnt
        FROM "Appointment" a
        WHERE a."tenantId" = ${req.user.tenantId}
          AND a."startTime" >= ${from}
          AND a."startTime" <= ${to}
        GROUP BY 1
        ORDER BY cnt DESC
      `;

      res.json({
        peakHours: rows.map((r) => ({ hour: r.hour, appointments: Number(r.cnt) })),
      });
    })
  );

  r.get(
    "/booking-metrics",
    requirePlan("PRO", "ENTERPRISE"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = rangeQuery.parse(req.query);
      const from = new Date(q.from);
      const to = new Date(q.to);

      const agg = await prisma.$queryRaw<{ avg_value: unknown; count: bigint }[]>`
        SELECT AVG(s.price) AS avg_value, COUNT(a.id)::bigint AS count
        FROM "Appointment" a
        JOIN "Service" s ON s.id = a."serviceId"
        WHERE a."tenantId" = ${req.user.tenantId}
          AND a."startTime" >= ${from}
          AND a."startTime" <= ${to}
      `;

      const row = agg[0];
      res.json({
        averageBookingValue: String(row?.avg_value ?? 0),
        appointmentCount: Number(row?.count ?? 0),
      });
    })
  );

  return r;
}
