import Stripe from "stripe";
import type { Env } from "../../config/env.js";

export function createStripeClient(env: Env): Stripe | null {
  if (!env.STRIPE_SECRET_KEY) return null;
  return new Stripe(env.STRIPE_SECRET_KEY, {
    typescript: true,
  });
}
