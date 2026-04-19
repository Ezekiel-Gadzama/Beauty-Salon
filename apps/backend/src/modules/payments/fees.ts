import { Decimal } from "@prisma/client/runtime/library";
import type { PaymentMethod } from "@prisma/client";

export function roundMoney(d: Decimal): Decimal {
  return new Decimal(d.toFixed(2, Decimal.ROUND_HALF_UP));
}

/** final = subtotal + subtotal * (pct/100) + fixed */
export function computeTotalWithFees(
  subtotal: Decimal,
  percentageFee: Decimal,
  fixedFee: Decimal
): { feeAmount: Decimal; totalAmount: Decimal } {
  const pctPart = subtotal.mul(percentageFee).div(100);
  const feeAmount = roundMoney(pctPart.add(fixedFee));
  const totalAmount = roundMoney(subtotal.add(feeAmount));
  return { feeAmount, totalAmount };
}

export const ONLINE_CHECKOUT_METHODS: PaymentMethod[] = [
  "STRIPE",
  "YOOMONEY",
  "BANK_TRANSFER",
];

export function isDeferredOnlineMethod(method: PaymentMethod): boolean {
  return ONLINE_CHECKOUT_METHODS.includes(method);
}
