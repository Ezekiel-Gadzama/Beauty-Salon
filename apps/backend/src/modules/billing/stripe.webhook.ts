import Stripe from "stripe";
import type { Logger } from "pino";
import { prisma } from "../../lib/prisma.js";
import type { Env } from "../../config/env.js";
import { createStripeClient } from "./stripe.client.js";
import {
  markChargeRefunded,
  markOrderPaidFromWebhook,
  markOrderPaymentFailed,
} from "../orders/order-fulfillment.js";
import type { RealtimeNotifier } from "../../socket/notifier.js";
import {
  SubscriptionBillingStatus,
  SubscriptionPlan,
} from "@prisma/client";
import { createHash } from "node:crypto";

function hashPayload(raw: Buffer): string {
  return createHash("sha256").update(raw).digest("hex");
}

export async function handleStripeWebhook(args: {
  env: Env;
  rawBody: Buffer;
  signature: string | undefined;
  logger: Logger;
  notifier: RealtimeNotifier;
}): Promise<{ status: number; message: string }> {
  const { env, rawBody, signature, logger, notifier } = args;
  const stripe = createStripeClient(env);
  if (!stripe || !env.STRIPE_WEBHOOK_SECRET) {
    return { status: 501, message: "Stripe not configured" };
  }
  if (!signature) {
    return { status: 400, message: "Missing stripe-signature" };
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    logger.warn({ e }, "stripe webhook signature failed");
    return { status: 400, message: "Invalid signature" };
  }

  const payloadHash = hashPayload(rawBody);
  try {
    await prisma.stripeEvent.create({
      data: { id: event.id, payloadHash },
    });
  } catch (e: unknown) {
    const code = e && typeof e === "object" && "code" in e ? String((e as { code: string }).code) : "";
    if (code === "P2002") {
      return { status: 200, message: "duplicate" };
    }
    throw e;
  }

  try {
    switch (event.type) {
      case "payment_intent.succeeded": {
        const pi = event.data.object as Stripe.PaymentIntent;
        const chargeId =
          typeof pi.latest_charge === "string" ? pi.latest_charge : pi.latest_charge?.id ?? null;
        if (pi.metadata?.orderId && pi.id) {
          await prisma.payment.updateMany({
            where: { orderId: pi.metadata.orderId as string },
            data: { stripePaymentIntentId: pi.id },
          });
        }
        if (pi.id) {
          await markOrderPaidFromWebhook(pi.id, chargeId);
        }
        break;
      }
      case "payment_intent.payment_failed": {
        const pi = event.data.object as Stripe.PaymentIntent;
        if (pi.id) {
          await markOrderPaymentFailed(pi.id, pi.last_payment_error?.message);
        }
        break;
      }
      case "charge.refunded": {
        const ch = event.data.object as Stripe.Charge;
        if (ch.id) {
          await markChargeRefunded(ch.id, notifier);
        }
        break;
      }
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        await syncSubscriptionRecord(sub, logger);
        break;
      }
      case "invoice.paid": {
        const inv = event.data.object as Stripe.Invoice;
        if (inv.subscription && typeof inv.subscription === "string") {
          const sub = await stripe.subscriptions.retrieve(inv.subscription);
          await syncSubscriptionRecord(sub, logger);
        }
        break;
      }
      case "invoice.payment_failed": {
        const inv = event.data.object as Stripe.Invoice;
        const customerId = typeof inv.customer === "string" ? inv.customer : inv.customer?.id;
        if (customerId) {
          await prisma.subscription.updateMany({
            where: { stripeCustomerId: customerId },
            data: { status: SubscriptionBillingStatus.PAST_DUE },
          });
        }
        break;
      }
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode === "subscription" && session.subscription && session.customer) {
          const subId =
            typeof session.subscription === "string"
              ? session.subscription
              : session.subscription.id;
          const custId =
            typeof session.customer === "string" ? session.customer : session.customer?.id;
          if (custId && subId) {
            const sub = await stripe.subscriptions.retrieve(subId);
            await syncSubscriptionRecord(sub, logger, custId);
          }
        }
        break;
      }
      default:
        logger.debug({ type: event.type }, "stripe webhook unhandled");
    }
  } catch (e) {
    logger.error({ err: e, eventId: event.id }, "stripe webhook handler error");
    return { status: 500, message: "handler error" };
  }

  return { status: 200, message: "ok" };
}

async function syncSubscriptionRecord(
  sub: Stripe.Subscription,
  logger: Logger,
  fallbackCustomerId?: string
): Promise<void> {
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? fallbackCustomerId;
  if (!customerId) return;

  let row = await prisma.subscription.findFirst({
    where: { OR: [{ stripeCustomerId: customerId }, { stripeSubscriptionId: sub.id }] },
  });
  const tenantFromMeta = sub.metadata?.tenantId;
  if (!row && tenantFromMeta) {
    row = await prisma.subscription.findUnique({
      where: { tenantId: tenantFromMeta },
    });
  }
  if (!row) {
    logger.warn({ customerId, subId: sub.id }, "no local subscription for Stripe customer");
    return;
  }

  const planMeta = sub.items.data[0]?.price?.metadata?.plan as SubscriptionPlan | undefined;
  const plan =
    planMeta && Object.values(SubscriptionPlan).includes(planMeta)
      ? planMeta
      : row.plan;

  const statusMap: Record<string, SubscriptionBillingStatus> = {
    active: SubscriptionBillingStatus.ACTIVE,
    past_due: SubscriptionBillingStatus.PAST_DUE,
    canceled: SubscriptionBillingStatus.CANCELED,
    unpaid: SubscriptionBillingStatus.PAST_DUE,
    trialing: SubscriptionBillingStatus.TRIALING,
    incomplete: SubscriptionBillingStatus.PAST_DUE,
    incomplete_expired: SubscriptionBillingStatus.CANCELED,
    paused: SubscriptionBillingStatus.PAST_DUE,
  };
  const status = statusMap[sub.status] ?? SubscriptionBillingStatus.ACTIVE;
  const periodEnd = sub.current_period_end
    ? new Date(sub.current_period_end * 1000)
    : null;

  await prisma.subscription.update({
    where: { id: row.id },
    data: {
      stripeCustomerId: customerId,
      stripeSubscriptionId: sub.id,
      plan,
      status,
      currentPeriodEnd: periodEnd,
    },
  });

  await prisma.tenant.update({
    where: { id: row.tenantId },
    data: { subscriptionPlan: plan },
  });
}
