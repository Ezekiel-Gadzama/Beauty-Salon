import type { PaymentMethod } from "@prisma/client";
import type { Env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import { ONLINE_CHECKOUT_METHODS } from "./fees.js";

export type PaymentOptionMethod = (typeof ONLINE_CHECKOUT_METHODS)[number];

export function resolveDefaultPaymentMethod(
  inferredCountry: string | undefined,
  preferred: PaymentMethod | null | undefined,
  allowed: PaymentOptionMethod[]
): PaymentOptionMethod {
  if (preferred && allowed.includes(preferred as PaymentOptionMethod)) {
    return preferred as PaymentOptionMethod;
  }
  if (inferredCountry === "RU") {
    if (allowed.includes("YOOMONEY")) return "YOOMONEY";
    if (allowed.includes("BANK_TRANSFER")) return "BANK_TRANSFER";
  }
  if (allowed.includes("STRIPE")) return "STRIPE";
  return allowed[0] ?? "BANK_TRANSFER";
}

export function getAllowedOnlineMethods(env: Env): PaymentOptionMethod[] {
  const allowed: PaymentOptionMethod[] = [];
  if (env.STRIPE_SECRET_KEY) allowed.push("STRIPE");
  if (env.YOOMONEY_RECEIVER_WALLET) allowed.push("YOOMONEY");
  allowed.push("BANK_TRANSFER");
  return allowed;
}

export async function buildPaymentOptions(args: {
  env: Env;
  tenantId: string;
  userId: string;
  inferredCountry: string | undefined;
}): Promise<{
  allowedMethods: PaymentOptionMethod[];
  defaultMethod: PaymentOptionMethod;
  inferredCountry: string | null;
}> {
  const allowedMethods = getAllowedOnlineMethods(args.env);
  const user = await prisma.user.findUnique({
    where: { id: args.userId },
    select: { preferredPaymentMethod: true },
  });
  const defaultMethod = resolveDefaultPaymentMethod(
    args.inferredCountry,
    user?.preferredPaymentMethod ?? undefined,
    allowedMethods
  );
  return {
    allowedMethods,
    defaultMethod,
    inferredCountry: args.inferredCountry ?? null,
  };
}
