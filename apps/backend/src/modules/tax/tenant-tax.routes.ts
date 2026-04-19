import { Router } from "express";
import { z } from "zod";
import { TaxMode } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";

const upsertSchema = z.object({
  mode: z.nativeEnum(TaxMode),
  label: z.string().max(120).optional().nullable(),
  ratePercent: z.number().min(0).max(100).optional().nullable(),
  flatAmount: z.number().min(0).optional().nullable(),
});

export function createTenantTaxRouter(
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const r = Router();
  r.use(authMw.requireAuth, requireRole("ADMIN"));

  r.get(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const row = await prisma.tenantTaxSettings.findUnique({
        where: { tenantId: req.user.tenantId },
      });
      res.json({ settings: row });
    })
  );

  r.put(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = upsertSchema.parse(req.body);
      const row = await prisma.tenantTaxSettings.upsert({
        where: { tenantId: req.user.tenantId },
        create: {
          tenantId: req.user.tenantId,
          mode: body.mode,
          label: body.label ?? undefined,
          ratePercent: body.ratePercent ?? undefined,
          flatAmount: body.flatAmount ?? undefined,
        },
        update: {
          mode: body.mode,
          label: body.label ?? undefined,
          ratePercent: body.ratePercent ?? undefined,
          flatAmount: body.flatAmount ?? undefined,
        },
      });
      res.json({ settings: row });
    })
  );

  return r;
}
