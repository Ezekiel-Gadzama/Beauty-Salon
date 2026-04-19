import { SubscriptionPlan } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";

const zero = new Decimal(0);

/** Platform take rate (percent of amount after tax), by tenant subscription tier */
export function platformTakePercent(plan: SubscriptionPlan): Decimal {
  switch (plan) {
    case SubscriptionPlan.BASIC:
      return new Decimal("2.0");
    case SubscriptionPlan.PRO:
      return new Decimal("1.0");
    case SubscriptionPlan.ENTERPRISE:
      return new Decimal("0.25");
    default:
      return zero;
  }
}

export function computePlatformFee(plan: SubscriptionPlan, afterTax: Decimal): Decimal {
  return afterTax.mul(platformTakePercent(plan)).div(100);
}
