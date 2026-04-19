import type { Logger } from "pino";
import { OrderStatus, PaymentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

export function startPaymentExpirySweep(logger: Logger, intervalMs = 60_000): () => void {
  const tick = async () => {
    try {
      const now = new Date();
      const expired = await prisma.order.findMany({
        where: {
          status: OrderStatus.AWAITING_PAYMENT,
          paymentExpiresAt: { lt: now },
        },
        select: { id: true },
        take: 200,
      });
      for (const o of expired) {
        await prisma.$transaction(async (tx) => {
          await tx.payment.updateMany({
            where: { orderId: o.id, status: PaymentStatus.PENDING },
            data: { status: PaymentStatus.FAILED },
          });
          await tx.order.update({
            where: { id: o.id },
            data: {
              status: OrderStatus.FAILED,
              failureReason: "payment_expired",
            },
          });
        });
      }
      if (expired.length > 0) {
        logger.info({ count: expired.length }, "expired unpaid orders marked failed");
      }
    } catch (e) {
      logger.error({ e }, "payment expiry sweep failed");
    }
  };
  void tick();
  const id = setInterval(() => void tick(), intervalMs);
  return () => clearInterval(id);
}
