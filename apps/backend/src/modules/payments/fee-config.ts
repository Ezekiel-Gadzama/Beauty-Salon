import { Decimal } from "@prisma/client/runtime/library";
import type { PaymentMethod } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { computeTotalWithFees } from "./fees.js";

const zero = new Decimal(0);

export async function loadFeeConfig(
  tenantId: string,
  method: PaymentMethod
): Promise<{ percentageFee: Decimal; fixedFee: Decimal }> {
  const row = await prisma.paymentMethodConfig.findUnique({
    where: { tenantId_method: { tenantId, method } },
  });
  const globalRow = await prisma.globalPaymentMethodDefault.findUnique({
    where: { method },
  });
  if (!row && !globalRow) {
    return { percentageFee: zero, fixedFee: zero };
  }
  if (row) {
    return {
      percentageFee: new Decimal(row.percentageFee.toString()),
      fixedFee: new Decimal(row.fixedFee.toString()),
    };
  }
  return {
    percentageFee: new Decimal(globalRow!.percentageFee.toString()),
    fixedFee: new Decimal(globalRow!.fixedFee.toString()),
  };
}

export async function applyTenantFees(
  tenantId: string,
  method: PaymentMethod,
  subtotal: Decimal
): Promise<{ feeAmount: Decimal; totalAmount: Decimal }> {
  const { percentageFee, fixedFee } = await loadFeeConfig(tenantId, method);
  return computeTotalWithFees(subtotal, percentageFee, fixedFee);
}
