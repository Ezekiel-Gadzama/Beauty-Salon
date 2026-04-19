import { OrderStatus, PaymentStatus, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../common/errors.js";
import { eventBus } from "../../common/events.js";
import type { RealtimeNotifier } from "../../socket/notifier.js";

export async function decrementStockForOrder(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: { productId: string; quantity: number }[]
): Promise<void> {
  for (const line of items) {
    const result = await tx.product.updateMany({
      where: {
        id: line.productId,
        tenantId,
        stock: { gte: line.quantity },
      },
      data: { stock: { decrement: line.quantity } },
    });
    if (result.count !== 1) {
      throw new AppError(409, "Insufficient stock at fulfillment", "STOCK");
    }
  }
}

export async function incrementStockForOrder(
  tx: Prisma.TransactionClient,
  tenantId: string,
  items: { productId: string; quantity: number }[]
): Promise<void> {
  for (const line of items) {
    await tx.product.updateMany({
      where: { id: line.productId, tenantId },
      data: { stock: { increment: line.quantity } },
    });
  }
}

type FindPaymentBy =
  | { stripePaymentIntentId: string }
  | { paymentId: string }
  | { externalPaymentId: string };

export async function completeOnlinePayment(args: {
  findBy: FindPaymentBy;
  stripeChargeId?: string | null;
}): Promise<void> {
  const result = await prisma.$transaction(async (tx) => {
    const payment =
      "paymentId" in args.findBy
        ? await tx.payment.findUnique({
            where: { id: args.findBy.paymentId },
            include: { order: { include: { items: true } } },
          })
        : await tx.payment.findFirst({
            where:
              "stripePaymentIntentId" in args.findBy
                ? { stripePaymentIntentId: args.findBy.stripePaymentIntentId }
                : { externalPaymentId: args.findBy.externalPaymentId },
            include: { order: { include: { items: true } } },
          });
    if (!payment) {
      throw new AppError(404, "Payment not found", "NOT_FOUND");
    }
    if (payment.status === PaymentStatus.COMPLETED) {
      return { tenantId: payment.order.tenantId, orderId: payment.orderId };
    }
    const order = payment.order;
    if (order.status === OrderStatus.COMPLETED) {
      return { tenantId: order.tenantId, orderId: order.id };
    }
    if (order.status === OrderStatus.CANCELLED || order.status === OrderStatus.FAILED) {
      throw new AppError(400, "Order not payable", "INVALID_ORDER");
    }

    await decrementStockForOrder(
      tx,
      order.tenantId,
      order.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))
    );

    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: PaymentStatus.COMPLETED,
        ...(args.stripeChargeId !== undefined
          ? { stripeChargeId: args.stripeChargeId ?? undefined }
          : {}),
      },
    });
    await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.COMPLETED, failureReason: null },
    });

    const paidOrder = await tx.order.findUnique({
      where: { id: order.id },
      select: { tenantId: true, referralCode: true },
    });
    if (paidOrder?.referralCode) {
      await tx.referralCode.updateMany({
        where: { tenantId: paidOrder.tenantId, code: paidOrder.referralCode },
        data: { uses: { increment: 1 } },
      });
    }

    return { tenantId: order.tenantId, orderId: order.id };
  });

  eventBus.emit("order.paid", { tenantId: result.tenantId, orderId: result.orderId });
}

/** Backwards-compatible entry for Stripe webhooks */
export async function markOrderPaidFromWebhook(
  stripePaymentIntentId: string,
  stripeChargeId: string | null
): Promise<void> {
  await completeOnlinePayment({
    findBy: { stripePaymentIntentId },
    stripeChargeId,
  });
}

export async function markOrderPaymentFailed(
  paymentIntentId: string,
  reason?: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { stripePaymentIntentId: paymentIntentId },
      include: { order: true },
    });
    if (!payment) return;
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.FAILED },
    });
    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        status: OrderStatus.FAILED,
        failureReason: reason ?? "payment_failed",
      },
    });
  });
}

export async function markOrderPaymentFailedByExternalId(
  externalPaymentId: string,
  reason?: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { externalPaymentId },
      include: { order: true },
    });
    if (!payment) return;
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.FAILED },
    });
    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        status: OrderStatus.FAILED,
        failureReason: reason ?? "payment_failed",
      },
    });
  });
}

export async function markOrderFailedByPaymentId(
  paymentId: string,
  reason?: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: paymentId },
      include: { order: true },
    });
    if (!payment) return;
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.FAILED },
    });
    await tx.order.update({
      where: { id: payment.orderId },
      data: {
        status: OrderStatus.FAILED,
        failureReason: reason ?? "payment_failed",
      },
    });
  });
}

export async function markChargeRefunded(
  stripeChargeId: string,
  notify: RealtimeNotifier
): Promise<void> {
  let tenantId: string | null = null;
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { stripeChargeId },
      include: { order: { include: { items: true } } },
    });
    if (!payment) return;
    if (payment.status === PaymentStatus.REFUNDED) return;

    const order = payment.order;
    tenantId = order.tenantId;
    if (order.status === OrderStatus.COMPLETED) {
      await incrementStockForOrder(
        tx,
        order.tenantId,
        order.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))
      );
    }

    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.REFUNDED },
    });
    await tx.order.update({
      where: { id: order.id },
      data: { status: OrderStatus.CANCELLED },
    });
  });

  if (tenantId) {
    notify.dashboardStats(tenantId, { event: "order_refunded" });
  }
}

/** Admin undo mistaken bank confirmation (or similar): restore stock, reverse payment */
export async function reverseCompletedPayment(args: {
  paymentId: string;
  tenantId: string;
  notify: RealtimeNotifier;
}): Promise<void> {
  let tenantId: string | null = null;
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { id: args.paymentId, order: { tenantId: args.tenantId } },
      include: { order: { include: { items: true } } },
    });
    if (!payment) {
      throw new AppError(404, "Payment not found", "NOT_FOUND");
    }
    if (payment.status !== PaymentStatus.COMPLETED) {
      throw new AppError(400, "Payment is not completed", "INVALID_STATE");
    }
    const order = payment.order;
    tenantId = order.tenantId;
    if (order.status === OrderStatus.COMPLETED) {
      await incrementStockForOrder(
        tx,
        order.tenantId,
        order.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))
      );
    }
    await tx.payment.update({
      where: { id: payment.id },
      data: { status: PaymentStatus.REVERSED },
    });
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: OrderStatus.CANCELLED,
        failureReason: "payment_reversed",
      },
    });
  });
  if (tenantId) {
    args.notify.dashboardStats(tenantId, { event: "payment_reversed" });
  }
}
