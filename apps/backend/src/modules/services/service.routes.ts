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
  durationMinutes: z.number().int().min(5).max(24 * 60),
  price: z.number().positive(),
  isActive: z.boolean().optional(),
});

export function createServiceRouter(authMw: ReturnType<typeof createAuthMiddleware>): Router {
  const r = Router();
  r.use(authMw.requireAuth, requireRole("ADMIN", "STAFF"));

  r.get(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const { take, skip } = parseListQuery(req.query, { defaultTake: 100, maxTake: 200 });
      const rows = await prisma.service.findMany({
        where: { tenantId: req.user.tenantId },
        orderBy: { name: "asc" },
        take,
        skip,
      });
      res.json({ services: rows, take, skip });
    })
  );

  r.post(
    "/",
    requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = bodySchema.parse(req.body);
      const s = await prisma.service.create({
        data: {
          tenantId: req.user.tenantId,
          name: body.name,
          durationMinutes: body.durationMinutes,
          price: body.price,
          isActive: body.isActive ?? true,
        },
      });
      res.status(201).json(s);
    })
  );

  r.patch(
    "/:id",
    requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = bodySchema.partial().parse(req.body);
      const s = await prisma.service.updateMany({
        where: { id: req.params.id, tenantId: req.user.tenantId },
        data: body,
      });
      if (s.count === 0) throw new AppError(404, "Not found", "NOT_FOUND");
      const updated = await prisma.service.findUniqueOrThrow({
        where: { id: req.params.id },
      });
      res.json(updated);
    })
  );

  r.delete(
    "/:id",
    requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const d = await prisma.service.deleteMany({
        where: { id: req.params.id, tenantId: req.user.tenantId },
      });
      if (d.count === 0) throw new AppError(404, "Not found", "NOT_FOUND");
      res.status(204).send();
    })
  );

  return r;
}
