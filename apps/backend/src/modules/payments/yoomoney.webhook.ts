import { createHash } from "node:crypto";
import { Decimal } from "@prisma/client/runtime/library";
import type { Logger } from "pino";
import type { Env } from "../../config/env.js";
import { prisma } from "../../lib/prisma.js";
import {
  completeOnlinePayment,
  markOrderFailedByPaymentId,
} from "../orders/order-fulfillment.js";
/** Verify notification per YooMoney HTTP notification (hash includes secret). */
function verifyYooMoneySha1(body: Record<string, string>, secret: string): boolean {
  const received = body.sha1_hash;
  if (!received) return false;
  const parts = [
    body.notification_type ?? "",
    body.operation_id ?? "",
    body.amount ?? "",
    body.currency ?? "",
    body.datetime ?? "",
    body.sender ?? "",
    body.codepro ?? "",
    body.label ?? "",
  ];
  const check = parts.join("&") + "&" + secret;
  const h = createHash("sha1").update(check).digest("hex");
  return h === received;
}

export async function handleYooMoneyNotification(args: {
  env: Env;
  body: Record<string, string>;
  logger: Logger;
}): Promise<{ status: number; message: string }> {
  const { env, body, logger } = args;
  const opId = body.operation_id;
  if (!opId) {
    return { status: 400, message: "missing operation_id" };
  }

  const dedupId = `yoomoney:${opId}`;
  try {
    await prisma.processedWebhook.create({ data: { id: dedupId } });
  } catch (e: unknown) {
    const code = e && typeof e === "object" && "code" in e ? String((e as { code: string }).code) : "";
    if (code === "P2002") {
      return { status: 200, message: "duplicate" };
    }
    throw e;
  }

  if (env.YOOMONEY_NOTIFICATION_SECRET) {
    const ok = verifyYooMoneySha1(body, env.YOOMONEY_NOTIFICATION_SECRET);
    if (!ok) {
      logger.warn("yoomoney notification sha1 mismatch");
      return { status: 400, message: "invalid signature" };
    }
  } else {
    logger.warn("YOOMONEY_NOTIFICATION_SECRET not set; accepting notification without hash verify");
  }

  const label = body.label;
  if (!label) {
    return { status: 400, message: "missing label" };
  }

  const payment = await prisma.payment.findUnique({
    where: { id: label },
    include: { order: true },
  });
  if (!payment || payment.method !== "YOOMONEY") {
    return { status: 404, message: "payment not found" };
  }

  if (body.unaccepted === "true") {
    await markOrderFailedByPaymentId(payment.id, "yoomoney_unaccepted");
    return { status: 200, message: "ok" };
  }

  const expected = new Decimal(payment.order.totalAmount.toString());
  const receivedAmt = new Decimal(body.amount ?? "0");
  if (!receivedAmt.equals(expected)) {
    logger.warn({ expected: expected.toString(), received: receivedAmt.toString() }, "yoomoney amount mismatch");
    return { status: 400, message: "amount mismatch" };
  }

  await prisma.payment.update({
    where: { id: payment.id },
    data: { externalPaymentId: opId },
  });

  await completeOnlinePayment({
    findBy: { paymentId: payment.id },
  });

  return { status: 200, message: "ok" };
}
