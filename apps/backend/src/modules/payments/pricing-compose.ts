import type { PaymentMethod } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { pricingService } from "../monetization/pricing.service.js";

/** @deprecated use pricingService.composeCheckoutTotals — kept for stable imports */
export async function composeCheckoutTotals(
  tenantId: string,
  paymentMethod: PaymentMethod,
  productSubtotal: Decimal
): Promise<{
  subtotalAmount: Decimal;
  taxAmount: Decimal;
  platformFeeAmount: Decimal;
  feeAmount: Decimal;
  totalAmount: Decimal;
}> {
  return pricingService.composeCheckoutTotals(tenantId, paymentMethod, productSubtotal);
}
