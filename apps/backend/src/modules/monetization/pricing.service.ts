import { SubscriptionPlan, type PaymentMethod } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import { prisma } from "../../lib/prisma.js";
import { applyTenantFees } from "../payments/fee-config.js";
import { platformTakePercent } from "../payments/platform-pricing.js";
import { computeTaxOnSubtotal } from "../payments/tenant-tax.js";

const zero = new Decimal(0);

/**
 * Centralizes checkout composition and effective plan resolution (DB catalog + tenant overrides).
 */
export class PricingService {
  async getEffectiveCommissionPercent(tenantId: string): Promise<Decimal> {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { planOverride: true },
    });
    if (!tenant) {
      throw new Error("Tenant missing");
    }
    if (tenant.planOverride?.platformCommissionPercent != null) {
      return new Decimal(tenant.planOverride.platformCommissionPercent.toString());
    }
    const catalog = await prisma.platformPlan.findFirst({
      where: { planKey: tenant.subscriptionPlan, active: true },
    });
    if (catalog) {
      return new Decimal(catalog.platformCommissionPercent.toString());
    }
    return platformTakePercent(tenant.subscriptionPlan);
  }

  async getEffectivePlanLimits(tenantId: string): Promise<{
    maxStaff: number;
    maxBookingsPerMonth: number;
    monthlyPrice: Decimal;
    planKey: SubscriptionPlan;
  }> {
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { planOverride: true },
    });
    if (!tenant) {
      throw new Error("Tenant missing");
    }
    const catalog = await prisma.platformPlan.findFirst({
      where: { planKey: tenant.subscriptionPlan, active: true },
    });
    const maxStaff =
      tenant.planOverride?.maxStaff ?? catalog?.maxStaff ?? defaultMaxStaff(tenant.subscriptionPlan);
    const maxBookings =
      tenant.planOverride?.maxBookingsPerMonth ??
      catalog?.maxBookingsPerMonth ??
      defaultMaxBookings(tenant.subscriptionPlan);
    const monthlyPrice =
      tenant.planOverride?.monthlyPriceOverride != null
        ? new Decimal(tenant.planOverride.monthlyPriceOverride.toString())
        : catalog
          ? new Decimal(catalog.monthlyPrice.toString())
          : defaultMonthlyPrice(tenant.subscriptionPlan);
    return {
      maxStaff,
      maxBookingsPerMonth: maxBookings,
      monthlyPrice,
      planKey: tenant.subscriptionPlan,
    };
  }

  async composeCheckoutTotals(
    tenantId: string,
    paymentMethod: PaymentMethod,
    productSubtotal: Decimal
  ): Promise<{
    subtotalAmount: Decimal;
    taxAmount: Decimal;
    platformFeeAmount: Decimal;
    feeAmount: Decimal;
    totalAmount: Decimal;
  }> {
    const { taxAmount, afterTax } = await computeTaxOnSubtotal(tenantId, productSubtotal);
    const commissionPct = await this.getEffectiveCommissionPercent(tenantId);
    const platformFeeAmount = afterTax.mul(commissionPct).div(100);
    const beforePaymentMethodFees = afterTax.add(platformFeeAmount);
    const { feeAmount, totalAmount } = await applyTenantFees(
      tenantId,
      paymentMethod,
      beforePaymentMethodFees
    );

    return {
      subtotalAmount: productSubtotal,
      taxAmount,
      platformFeeAmount,
      feeAmount,
      totalAmount,
    };
  }
}

function defaultMaxStaff(plan: SubscriptionPlan): number {
  switch (plan) {
    case SubscriptionPlan.BASIC:
      return 10;
    case SubscriptionPlan.PRO:
      return 50;
    case SubscriptionPlan.ENTERPRISE:
      return 500;
    default:
      return 10;
  }
}

function defaultMaxBookings(plan: SubscriptionPlan): number {
  switch (plan) {
    case SubscriptionPlan.BASIC:
      return 500;
    case SubscriptionPlan.PRO:
      return 5000;
    case SubscriptionPlan.ENTERPRISE:
      return 100_000;
    default:
      return 500;
  }
}

function defaultMonthlyPrice(plan: SubscriptionPlan): Decimal {
  switch (plan) {
    case SubscriptionPlan.BASIC:
      return new Decimal("29");
    case SubscriptionPlan.PRO:
      return new Decimal("99");
    case SubscriptionPlan.ENTERPRISE:
      return new Decimal("249");
    default:
      return zero;
  }
}

export const pricingService = new PricingService();
