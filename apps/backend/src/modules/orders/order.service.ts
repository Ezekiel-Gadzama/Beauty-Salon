import {
  OrderStatus,
  OrderType,
  PaymentMethod,
  PaymentStatus,
  Prisma,
} from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../common/errors.js";
import type { JwtPayload } from "@beauty-salon/types";
import type { Env } from "../../config/env.js";
import {
  attachStripePaymentIntent,
  getStripePaymentIntentClientSecret,
} from "../billing/stripe.orders.js";
import { isDeferredOnlineMethod } from "../payments/fees.js";
import { buildYooMoneyQuickpayUrl } from "../payments/yoomoney.quickpay.js";
import { generateBankTransferReference } from "../payments/bank-transfer.js";
import { composeCheckoutTotals } from "../payments/pricing-compose.js";
import { eventBus } from "../../common/events.js";
import type { RevenueAllocationService } from "../monetization/revenue-allocation.service.js";

export class OrderService {
  constructor(
    private readonly env: Env,
    private readonly revenueAllocation?: RevenueAllocationService
  ) {}

  async create(
    tenantId: string,
    actor: JwtPayload,
    input: {
      type: OrderType;
      customerId?: string | null;
      items: { productId: string; quantity: number }[];
      paymentMethod: PaymentMethod;
      idempotencyKey?: string | null;
      referralCode?: string | null;
    }
  ) {
    if (input.items.length === 0) {
      throw new AppError(400, "Order needs items", "VALIDATION");
    }

    let paymentMethod = input.paymentMethod;
    if (input.type === OrderType.ONLINE && paymentMethod === PaymentMethod.ONLINE) {
      paymentMethod = PaymentMethod.STRIPE;
    }

    let customerId: string | null | undefined = input.customerId;

    if (actor.role === "CUSTOMER") {
      const cust = await prisma.customer.findUnique({
        where: { userId: actor.sub },
      });
      if (!cust || (input.customerId && input.customerId !== cust.id)) {
        throw new AppError(403, "Invalid customer", "FORBIDDEN");
      }
      customerId = cust.id;
    }

    if (input.idempotencyKey) {
      const existing = await prisma.order.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: { items: true, payments: true },
      });
      if (existing && existing.tenantId === tenantId) {
        return this.resumeDeferredOrderResponse(existing);
      }
    }

    const deferredOnline = input.type === OrderType.ONLINE && isDeferredOnlineMethod(paymentMethod);
    const referral =
      input.referralCode?.trim() && input.referralCode.trim().length > 0
        ? input.referralCode.trim()
        : null;

    if (deferredOnline) {
      const out = await this.createDeferredOnlineOrder(
        tenantId,
        customerId ?? null,
        input.items,
        paymentMethod,
        input.idempotencyKey ?? null,
        referral
      );
      eventBus.emit("order.created", { tenantId, id: out.order.id, status: out.order.status });
      return out.response;
    }

    const order = await prisma.$transaction(
      async (tx) => {
        const { lines, total: productSubtotal } = await this.buildLines(tx, tenantId, input.items);
        const composed = await composeCheckoutTotals(tenantId, paymentMethod, productSubtotal);

        const created = await tx.order.create({
          data: {
            tenantId,
            customerId: customerId ?? null,
            subtotalAmount: composed.subtotalAmount,
            taxAmount: composed.taxAmount,
            platformFeeAmount: composed.platformFeeAmount,
            totalAmount: composed.totalAmount,
            referralCode: referral ?? undefined,
            type: input.type,
            status: OrderStatus.COMPLETED,
            items: {
              create: lines.map((l) => ({
                productId: l.productId,
                quantity: l.quantity,
                unitPrice: l.unitPrice,
              })),
            },
            payments: {
              create: {
                amount: composed.totalAmount,
                feeAmount: composed.feeAmount,
                method: paymentMethod,
                status: PaymentStatus.COMPLETED,
              },
            },
          },
          include: { items: true, payments: true },
        });

        if (referral) {
          const rc = await tx.referralCode.findUnique({
            where: { tenantId_code: { tenantId, code: referral } },
          });
          if (rc) {
            await tx.referralCode.update({
              where: { id: rc.id },
              data: { uses: { increment: 1 } },
            });
          }
        }

        for (const line of input.items) {
          const result = await tx.product.updateMany({
            where: {
              id: line.productId,
              tenantId,
              stock: { gte: line.quantity },
            },
            data: { stock: { decrement: line.quantity } },
          });
          if (result.count !== 1) {
            throw new AppError(409, "Stock changed — retry", "STOCK");
          }
        }

        return created;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
    );

    eventBus.emit("order.created", { tenantId, id: order.id, status: order.status });
    void this.revenueAllocation?.recordForOrder(order.id);

    return order;
  }

  private paymentExpiry(): Date {
    const mins = this.env.PAYMENT_ORDER_EXPIRY_MINUTES ?? 1440;
    return new Date(Date.now() + mins * 60 * 1000);
  }

  private async resumeDeferredOrderResponse(
    order: Prisma.OrderGetPayload<{ include: { items: true; payments: true } }>
  ): Promise<Record<string, unknown>> {
    if (order.status !== OrderStatus.AWAITING_PAYMENT) {
      return order;
    }
    const payment = order.payments[0];
    if (!payment) return order;

    if (payment.method === PaymentMethod.STRIPE && payment.stripePaymentIntentId) {
      const clientSecret = await getStripePaymentIntentClientSecret(
        this.env,
        payment.stripePaymentIntentId
      );
      return { ...order, clientSecret, yooMoneyUrl: null, bankTransfer: null };
    }
    if (payment.method === PaymentMethod.YOOMONEY) {
      const url = buildYooMoneyQuickpayUrl({
        env: this.env,
        orderId: order.id,
        amount: order.totalAmount.toString(),
        label: payment.id,
      });
      return { ...order, clientSecret: null, yooMoneyUrl: url, bankTransfer: null };
    }
    if (payment.method === PaymentMethod.BANK_TRANSFER) {
      const tenant = await prisma.tenant.findUnique({ where: { id: order.tenantId } });
      return {
        ...order,
        clientSecret: null,
        yooMoneyUrl: null,
        bankTransfer: {
          reference: payment.bankTransferReference,
          amount: order.totalAmount.toString(),
          instructions: tenant?.bankTransferInstructions ?? null,
        },
      };
    }
    return order;
  }

  private async createDeferredOnlineOrder(
    tenantId: string,
    customerId: string | null,
    items: { productId: string; quantity: number }[],
    paymentMethod: PaymentMethod,
    idempotencyKey: string | null,
    referral: string | null
  ) {
    const order = await prisma.$transaction(async (tx) => {
      const { lines, total: productSubtotal } = await this.buildLines(tx, tenantId, items);
      const composed = await composeCheckoutTotals(tenantId, paymentMethod, productSubtotal);

      const created = await tx.order.create({
        data: {
          tenantId,
          customerId,
          subtotalAmount: composed.subtotalAmount,
          taxAmount: composed.taxAmount,
          platformFeeAmount: composed.platformFeeAmount,
          totalAmount: composed.totalAmount,
          referralCode: referral ?? undefined,
          type: OrderType.ONLINE,
          status: OrderStatus.AWAITING_PAYMENT,
          paymentExpiresAt: this.paymentExpiry(),
          ...(idempotencyKey ? { idempotencyKey } : {}),
          items: {
            create: lines.map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
            })),
          },
          payments: {
            create: {
              amount: composed.totalAmount,
              feeAmount: composed.feeAmount,
              method: paymentMethod,
              status: PaymentStatus.PENDING,
            },
          },
        },
        include: { items: true, payments: true },
      });

      if (paymentMethod === PaymentMethod.BANK_TRANSFER) {
        const ref = generateBankTransferReference(created.id);
        await tx.payment.updateMany({
          where: { orderId: created.id },
          data: { bankTransferReference: ref },
        });
      }

      return prisma.order.findUniqueOrThrow({
        where: { id: created.id },
        include: { items: true, payments: true },
      });
    });

    const payment = order.payments[0];
    if (!payment) throw new AppError(500, "Payment row missing", "INTERNAL");

    let response: Record<string, unknown> = { ...order };

    if (paymentMethod === PaymentMethod.STRIPE) {
      const { clientSecret } = await attachStripePaymentIntent({
        env: this.env,
        orderId: order.id,
        tenantId,
        totalAmount: order.totalAmount,
      });
      const refreshed = await prisma.order.findUniqueOrThrow({
        where: { id: order.id },
        include: { items: true, payments: true },
      });
      response = { ...refreshed, clientSecret, yooMoneyUrl: null, bankTransfer: null };
    } else if (paymentMethod === PaymentMethod.YOOMONEY) {
      const url = buildYooMoneyQuickpayUrl({
        env: this.env,
        orderId: order.id,
        amount: order.totalAmount.toString(),
        label: payment.id,
      });
      if (!url) {
        throw new AppError(503, "YooMoney is not configured", "YOOMONEY_UNAVAILABLE");
      }
      response = { ...order, clientSecret: null, yooMoneyUrl: url, bankTransfer: null };
    } else if (paymentMethod === PaymentMethod.BANK_TRANSFER) {
      const tenant = await prisma.tenant.findUnique({ where: { id: tenantId } });
      const ref = await prisma.payment.findFirst({
        where: { orderId: order.id },
        select: { bankTransferReference: true },
      });
      response = {
        ...order,
        clientSecret: null,
        yooMoneyUrl: null,
        bankTransfer: {
          reference: ref?.bankTransferReference,
          amount: order.totalAmount.toString(),
          instructions: tenant?.bankTransferInstructions ?? null,
        },
      };
    }

    return { order, response };
  }

  private async buildLines(
    tx: Prisma.TransactionClient,
    tenantId: string,
    items: { productId: string; quantity: number }[]
  ) {
    let total = new Decimal(0);
    const lines: { productId: string; quantity: number; unitPrice: Decimal }[] = [];

    for (const line of items) {
      const product = await tx.product.findFirst({
        where: { id: line.productId, tenantId },
      });
      if (!product) {
        throw new AppError(404, `Product ${line.productId} not found`, "NOT_FOUND");
      }
      if (product.stock < line.quantity) {
        throw new AppError(400, `Insufficient stock for ${product.name}`, "STOCK");
      }
      const unit = new Decimal(product.price.toString());
      const lineTotal = unit.mul(line.quantity);
      total = total.add(lineTotal);
      lines.push({
        productId: product.id,
        quantity: line.quantity,
        unitPrice: unit,
      });
    }

    return { lines, total };
  }

  async list(
    tenantId: string,
    actor: JwtPayload,
    opts?: { take?: number; skip?: number }
  ) {
    const where: Prisma.OrderWhereInput = { tenantId };
    if (actor.role === "CUSTOMER") {
      const cust = await prisma.customer.findUnique({
        where: { userId: actor.sub },
      });
      if (!cust) return [];
      where.customerId = cust.id;
    }
    const take = Math.min(opts?.take ?? 50, 200);
    const skip = opts?.skip ?? 0;
    return prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        items: { include: { product: true } },
        payments: true,
        customer: { include: { user: { select: { email: true } } } },
      },
      take,
      skip,
    });
  }
}
