import { Router } from "express";
import { z } from "zod";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import { parseListQuery } from "../../common/pagination.js";

const bodySchema = z.object({
  name: z.string().min(1).max(200),
  price: z.number().positive(),
  cost: z.number().nonnegative().optional().nullable(),
  stock: z.number().int().min(0),
  lowStockThreshold: z.number().int().min(0).optional().nullable(),
});

export function createProductRouter(authMw: ReturnType<typeof createAuthMiddleware>): Router {
  const r = Router();
  r.use(authMw.requireAuth);

  r.get(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const { take, skip } = parseListQuery(req.query, { defaultTake: 100, maxTake: 200 });
      const rows = await prisma.product.findMany({
        where: { tenantId: req.user.tenantId },
        orderBy: { name: "asc" },
        take,
        skip,
      });
      res.json({ products: rows, take, skip });
    })
  );

  r.post(
    "/",
    requireRole("ADMIN", "STAFF"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = bodySchema.parse(req.body);
      const p = await prisma.product.create({
        data: { tenantId: req.user.tenantId, ...body },
      });
      res.status(201).json(p);
    })
  );

  r.patch(
    "/:id",
    requireRole("ADMIN", "STAFF"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = bodySchema.partial().parse(req.body);
      const u = await prisma.product.updateMany({
        where: { id: req.params.id, tenantId: req.user.tenantId },
        data: body,
      });
      if (u.count === 0) throw new AppError(404, "Not found", "NOT_FOUND");
      res.json(await prisma.product.findUniqueOrThrow({ where: { id: req.params.id } }));
    })
  );

  r.delete(
    "/:id",
    requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const d = await prisma.product.deleteMany({
        where: { id: req.params.id, tenantId: req.user.tenantId },
      });
      if (d.count === 0) throw new AppError(404, "Not found", "NOT_FOUND");
      res.status(204).send();
    })
  );

  return r;
}
