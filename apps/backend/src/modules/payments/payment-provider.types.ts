import type { PaymentMethod } from "@prisma/client";
import type { Decimal } from "@prisma/client/runtime/library";
import type { Env } from "../../config/env.js";
import type { RealtimeNotifier } from "../../socket/notifier.js";
import type { Logger } from "pino";

/** Extension point for additional acquirers: implement and register in OrderService / webhooks. */
export interface PaymentProviderContext {
  env: Env;
  tenantId: string;
  orderId: string;
  paymentId: string;
  totalAmount: Decimal;
  notifier: RealtimeNotifier;
  logger: Logger;
}

export interface PaymentProvider {
  readonly method: PaymentMethod;
  /** Create remote payment (Stripe PI, YooMoney URL, bank reference). */
  createPayment(ctx: PaymentProviderContext): Promise<Record<string, unknown>>;
}
