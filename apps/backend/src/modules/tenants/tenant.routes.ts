import { Router } from "express";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { AppError } from "../../common/errors.js";

export function createTenantRouter(authMw: ReturnType<typeof createAuthMiddleware>): Router {
  const r = Router();

  r.get(
    "/:id",
    authMw.requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      if (req.params.id !== req.user.tenantId) {
        throw new AppError(403, "Forbidden", "FORBIDDEN");
      }
      const tenant = await prisma.tenant.findUnique({
        where: { id: req.params.id },
        include: { subscriptions: true },
      });
      if (!tenant) throw new AppError(404, "Not found", "NOT_FOUND");
      res.json(tenant);
    })
  );

  return r;
}
