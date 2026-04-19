import { Router } from "express";
import { z } from "zod";
import { PaymentMethod, Prisma } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import { completeOnlinePayment, reverseCompletedPayment } from "../orders/order-fulfillment.js";
import type { RealtimeNotifier } from "../../socket/notifier.js";

const feeSchema = z.object({
  method: z.nativeEnum(PaymentMethod),
  percentageFee: z.number().min(0).max(100),
  fixedFee: z.number().min(0),
});

const bankInstructionsSchema = z.object({
  bankTransferInstructions: z.record(z.unknown()).nullable(),
});

const onlineMethods = new Set<PaymentMethod>([
  PaymentMethod.STRIPE,
  PaymentMethod.YOOMONEY,
  PaymentMethod.BANK_TRANSFER,
]);

export function createPaymentAdminRouter(
  authMw: ReturnType<typeof createAuthMiddleware>,
  notifier: RealtimeNotifier
): Router {
  const r = Router();
  r.use(authMw.requireAuth, requireRole("ADMIN"));

  r.get(
    "/payment-method-config",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const rows = await prisma.paymentMethodConfig.findMany({
        where: { tenantId: req.user.tenantId },
      });
      res.json({ configs: rows });
    })
  );

  r.put(
    "/payment-method-config",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = feeSchema.parse(req.body);
      if (!onlineMethods.has(body.method)) {
        throw new AppError(400, "Fees apply to online checkout methods only", "VALIDATION");
      }
      const row = await prisma.paymentMethodConfig.upsert({
        where: {
          tenantId_method: { tenantId: req.user.tenantId, method: body.method },
        },
        create: {
          tenantId: req.user.tenantId,
          method: body.method,
          percentageFee: body.percentageFee,
          fixedFee: body.fixedFee,
        },
        update: {
          percentageFee: body.percentageFee,
          fixedFee: body.fixedFee,
        },
      });
      res.json(row);
    })
  );

  r.patch(
    "/tenant-bank-instructions",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = bankInstructionsSchema.parse(req.body);
      const t = await prisma.tenant.update({
        where: { id: req.user.tenantId },
        data: {
          bankTransferInstructions:
            body.bankTransferInstructions === null
              ? Prisma.JsonNull
              : (body.bankTransferInstructions as Prisma.InputJsonValue),
        },
      });
      res.json({ bankTransferInstructions: t.bankTransferInstructions });
    })
  );

  r.get(
    "/pending-bank-transfers",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const orders = await prisma.order.findMany({
        where: {
          tenantId: req.user.tenantId,
          status: "AWAITING_PAYMENT",
          payments: { some: { method: "BANK_TRANSFER", status: "PENDING" } },
        },
        include: {
          payments: true,
          customer: { include: { user: { select: { email: true } } } },
        },
        orderBy: { createdAt: "asc" },
        take: 100,
      });
      res.json({ orders });
    })
  );

  r.post(
    "/payments/:paymentId/confirm-bank",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const payment = await prisma.payment.findFirst({
        where: {
          id: req.params.paymentId,
          method: "BANK_TRANSFER",
          status: "PENDING",
          order: { tenantId: req.user.tenantId },
        },
        include: { order: true },
      });
      if (!payment) throw new AppError(404, "Pending bank payment not found", "NOT_FOUND");

      await completeOnlinePayment({
        findBy: { paymentId: payment.id },
      });
      res.json({ ok: true });
    })
  );

  r.post(
    "/payments/:paymentId/reverse",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      await reverseCompletedPayment({
        paymentId: req.params.paymentId,
        tenantId: req.user.tenantId,
        notify: notifier,
      });
      res.json({ ok: true });
    })
  );

  return r;
}
