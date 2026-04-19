import { Router } from "express";
import { z } from "zod";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { asyncHandler } from "../../common/async-handler.js";
import { AppError } from "../../common/errors.js";
import type { Env } from "../../config/env.js";
import { buildPaymentOptions } from "./payment-options.service.js";
import { prisma } from "../../lib/prisma.js";

const preferenceSchema = z.object({
  preferredPaymentMethod: z.enum(["STRIPE", "YOOMONEY", "BANK_TRANSFER"]).nullable(),
});

export function createPaymentOptionsRouter(
  env: Env,
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const r = Router();
  r.use(authMw.requireAuth);

  r.get(
    "/options",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const opts = await buildPaymentOptions({
        env,
        tenantId: req.user.tenantId,
        userId: req.user.sub,
        inferredCountry: req.inferredCountryCode,
      });
      res.json(opts);
    })
  );

  r.patch(
    "/preference",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = preferenceSchema.parse(req.body);
      await prisma.user.update({
        where: { id: req.user.sub },
        data: { preferredPaymentMethod: body.preferredPaymentMethod },
      });
      res.json({ ok: true });
    })
  );

  return r;
}
