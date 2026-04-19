import { OrderStatus, PaymentStatus } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "../../lib/prisma.js";
import type { Logger } from "pino";

const zero = new Decimal(0);

/**
 * Persists revenue split per settled payment (idempotent on paymentId).
 */
export class RevenueAllocationService {
  constructor(private readonly logger: Logger) {}

  async recordForOrder(orderId: string): Promise<void> {
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { payments: true },
    });
    if (!order || order.status !== OrderStatus.COMPLETED) {
      return;
    }
    const payment = order.payments.find((p) => p.status === PaymentStatus.COMPLETED);
    if (!payment) {
      return;
    }

    try {
      await prisma.revenueAllocation.create({
        data: {
          tenantId: order.tenantId,
          orderId: order.id,
          paymentId: payment.id,
          grossAmount: order.totalAmount,
          taxAmount: order.taxAmount ?? undefined,
          platformCut: order.platformFeeAmount ?? zero,
          paymentMethodFee: payment.feeAmount ?? zero,
          netSalonRevenue: computeNetSalon(
            order.totalAmount,
            order.platformFeeAmount,
            payment.feeAmount
          ),
          platformRevenue: computePlatformRevenue(order.platformFeeAmount, payment.feeAmount),
        },
      });
    } catch (e: unknown) {
      const code = e && typeof e === "object" && "code" in e ? String((e as { code: string }).code) : "";
      if (code === "P2002") {
        return;
      }
      this.logger.error({ err: e, orderId }, "revenue allocation failed");
    }
  }
}

function computeNetSalon(
  total: Decimal,
  platformCut: Decimal | null | undefined,
  fee: Decimal | null | undefined
): Decimal {
  const pc = platformCut ?? zero;
  const f = fee ?? zero;
  return total.sub(pc).sub(f);
}

function computePlatformRevenue(
  platformCut: Decimal | null | undefined,
  fee: Decimal | null | undefined
): Decimal {
  return (platformCut ?? zero).add(fee ?? zero);
}
