import type { Env } from "../../config/env.js";
import { createStripeClient } from "./stripe.client.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../common/errors.js";
import { Decimal } from "@prisma/client/runtime/library";

const DEFAULT_CURRENCY = "usd";

export async function attachStripePaymentIntent(args: {
  env: Env;
  orderId: string;
  tenantId: string;
  totalAmount: Decimal;
}): Promise<{ clientSecret: string | null; paymentIntentId: string }> {
  const stripe = createStripeClient(args.env);
  if (!stripe) {
    throw new AppError(503, "Stripe is not configured", "STRIPE_UNAVAILABLE");
  }

  const amountCents = Math.round(Number(args.totalAmount.toString()) * 100);
  if (amountCents < 50) {
    throw new AppError(400, "Order total too small for card payment", "VALIDATION");
  }

  const pi = await stripe.paymentIntents.create({
    amount: amountCents,
    currency: args.env.STRIPE_CURRENCY || DEFAULT_CURRENCY,
    automatic_payment_methods: { enabled: true },
    metadata: {
      orderId: args.orderId,
      tenantId: args.tenantId,
    },
  });

  await prisma.payment.updateMany({
    where: { orderId: args.orderId },
    data: { stripePaymentIntentId: pi.id },
  });

  return { clientSecret: pi.client_secret, paymentIntentId: pi.id };
}

export async function getStripePaymentIntentClientSecret(
  env: Env,
  paymentIntentId: string
): Promise<string | null> {
  const stripe = createStripeClient(env);
  if (!stripe) return null;
  const pi = await stripe.paymentIntents.retrieve(paymentIntentId);
  return pi.client_secret;
}
