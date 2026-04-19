import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import { parseListQuery } from "../../common/pagination.js";

const patchSchema = z.object({
  phone: z.string().max(32).optional().nullable(),
  notes: z.string().max(5000).optional().nullable(),
  preferences: z.record(z.unknown()).optional().nullable(),
});

export function createCustomerRouter(authMw: ReturnType<typeof createAuthMiddleware>): Router {
  const r = Router();
  r.use(authMw.requireAuth);

  r.get(
    "/",
    requireRole("ADMIN", "STAFF"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const { take, skip } = parseListQuery(req.query, { defaultTake: 50, maxTake: 200 });
      const rows = await prisma.customer.findMany({
        where: { tenantId: req.user.tenantId },
        include: { user: { select: { email: true, id: true } } },
        orderBy: { createdAt: "desc" },
        take,
        skip,
      });
      res.json({ customers: rows, take, skip });
    })
  );

  r.get(
    "/me",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      if (req.user.role !== "CUSTOMER") {
        throw new AppError(403, "Customers only", "FORBIDDEN");
      }
      const row = await prisma.customer.findUnique({
        where: { userId: req.user.sub },
        include: { user: { select: { email: true } } },
      });
      if (!row) throw new AppError(404, "Not found", "NOT_FOUND");
      res.json(row);
    })
  );

  r.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = patchSchema.parse(req.body);

      const target = await prisma.customer.findFirst({
        where: { id: req.params.id, tenantId: req.user.tenantId },
      });
      if (!target) throw new AppError(404, "Not found", "NOT_FOUND");

      if (req.user.role === "CUSTOMER") {
        const self = await prisma.customer.findUnique({
          where: { userId: req.user.sub },
        });
        if (!self || self.id !== target.id) {
          throw new AppError(403, "Forbidden", "FORBIDDEN");
        }
      }

      const data: Prisma.CustomerUpdateInput = {
        phone: body.phone,
        notes: body.notes,
      };
      if (body.preferences !== undefined) {
        data.preferences =
          body.preferences === null
            ? Prisma.JsonNull
            : (body.preferences as Prisma.InputJsonValue);
      }
      const updated = await prisma.customer.update({
        where: { id: target.id },
        data,
      });
      res.json(updated);
    })
  );

  return r;
}
