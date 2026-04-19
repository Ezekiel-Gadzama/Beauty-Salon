import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import type { Env } from "../../config/env.js";
import { createStripeClient } from "./stripe.client.js";
import { prisma } from "../../lib/prisma.js";

const checkoutSchema = z.object({
  priceId: z.string().min(1),
  successUrl: z.string().url().optional(),
  cancelUrl: z.string().url().optional(),
});

export function createBillingRouter(
  env: Env,
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const r = Router();

  r.post(
    "/checkout-session",
    authMw.requireAuth,
    requireRole("ADMIN"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const stripe = createStripeClient(env);
      if (!stripe) {
        res.status(501).json({
          message: "Stripe not configured",
          code: "NOT_CONFIGURED",
        });
        return;
      }

      const body = checkoutSchema.parse(req.body);
      const tenantId = req.user.tenantId;

      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      if (!tenant) throw new AppError(404, "Tenant not found", "NOT_FOUND");

      const sub = await prisma.subscription.findUnique({ where: { tenantId } });
      if (!sub) {
        throw new AppError(404, "Subscription row missing", "NOT_FOUND");
      }

      let customerId = sub.stripeCustomerId;
      if (!customerId) {
        const customer = await stripe.customers.create({
          name: tenant.name,
          metadata: { tenantId },
        });
        customerId = customer.id;
        await prisma.subscription.update({
          where: { tenantId },
          data: { stripeCustomerId: customerId },
        });
      }

      const base = env.APP_BASE_URL ?? "http://localhost:8080";
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer: customerId,
        line_items: [{ price: body.priceId, quantity: 1 }],
        success_url: body.successUrl ?? `${base}/?subscription=success`,
        cancel_url: body.cancelUrl ?? `${base}/?subscription=cancel`,
        metadata: { tenantId },
        subscription_data: {
          metadata: { tenantId },
        },
      });

      res.json({ url: session.url, sessionId: session.id });
    })
  );

  return r;
}
