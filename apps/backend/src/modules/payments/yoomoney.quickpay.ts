import type { Env } from "../../config/env.js";

/** Hosted Quickpay form (wallet receiver). Amount in rubles (or currency unit). */
export function buildYooMoneyQuickpayUrl(args: {
  env: Env;
  orderId: string;
  amount: string;
  label: string;
}): string | null {
  const receiver = args.env.YOOMONEY_RECEIVER_WALLET;
  if (!receiver) return null;
  const base = new URL("https://yoomoney.ru/quickpay/confirm.xml");
  base.searchParams.set("receiver", receiver);
  base.searchParams.set("quickpay-form", "shop");
  base.searchParams.set("targets", `Order ${args.orderId}`);
  base.searchParams.set("sum", args.amount);
  base.searchParams.set("label", args.label);
  base.searchParams.set("need-fio", "false");
  base.searchParams.set("need-email", "false");
  base.searchParams.set("need-phone", "false");
  base.searchParams.set("need-address", "false");
  if (args.env.APP_BASE_URL) {
    base.searchParams.set(
      "successURL",
      `${args.env.APP_BASE_URL.replace(/\/$/, "")}/checkout?orderId=${encodeURIComponent(args.orderId)}`
    );
  }
  return base.toString();
}
