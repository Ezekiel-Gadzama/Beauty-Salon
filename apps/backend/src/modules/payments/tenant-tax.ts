import { TaxMode } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "../../lib/prisma.js";

const zero = new Decimal(0);

/**
 * Tax is applied to product subtotal. Returns tax line and amount after tax (before platform / payment fees).
 */
export async function computeTaxOnSubtotal(
  tenantId: string,
  productSubtotal: Decimal
): Promise<{ taxAmount: Decimal; afterTax: Decimal }> {
  const ts = await prisma.tenantTaxSettings.findUnique({ where: { tenantId } });
  if (!ts || ts.mode === TaxMode.NONE) {
    return { taxAmount: zero, afterTax: productSubtotal };
  }
  if (ts.mode === TaxMode.PERCENT && ts.ratePercent) {
    const rate = new Decimal(ts.ratePercent.toString());
    const tax = productSubtotal.mul(rate).div(100);
    return { taxAmount: tax, afterTax: productSubtotal.add(tax) };
  }
  if (ts.mode === TaxMode.FLAT && ts.flatAmount) {
    const flat = new Decimal(ts.flatAmount.toString());
    return { taxAmount: flat, afterTax: productSubtotal.add(flat) };
  }
  return { taxAmount: zero, afterTax: productSubtotal };
}
