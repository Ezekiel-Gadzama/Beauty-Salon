import { prisma } from "../../lib/prisma.js";
import { pricingService } from "./pricing.service.js";

export class BillingService {
  async getSalonSummary(tenantId: string) {
    const limits = await pricingService.getEffectivePlanLimits(tenantId);
    const subscription = await prisma.subscription.findUnique({
      where: { tenantId },
    });
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);

    const periodAlloc = await prisma.revenueAllocation.aggregate({
      where: { tenantId, createdAt: { gte: monthStart } },
      _sum: {
        platformCut: true,
        paymentMethodFee: true,
        netSalonRevenue: true,
        grossAmount: true,
        platformRevenue: true,
      },
      _count: true,
    });

    const catalog = await prisma.platformPlan.findFirst({
      where: { planKey: limits.planKey, active: true },
    });

    return {
      planKey: limits.planKey,
      planName: catalog?.name ?? limits.planKey,
      monthlySubscriptionPrice: limits.monthlyPrice.toString(),
      subscription: subscription
        ? {
            status: subscription.status,
            plan: subscription.plan,
            currentPeriodEnd: subscription.currentPeriodEnd,
            stripeSubscriptionId: subscription.stripeSubscriptionId,
          }
        : null,
      limits: {
        maxStaff: limits.maxStaff,
        maxBookingsPerMonth: limits.maxBookingsPerMonth,
      },
      monthToDate: {
        orderSettlements: periodAlloc._count,
        grossRevenue: periodAlloc._sum.grossAmount?.toString() ?? "0",
        netSalonAfterFees: periodAlloc._sum.netSalonRevenue?.toString() ?? "0",
        platformCommission: periodAlloc._sum.platformCut?.toString() ?? "0",
        paymentProcessingFees: periodAlloc._sum.paymentMethodFee?.toString() ?? "0",
        platformTotalShare: periodAlloc._sum.platformRevenue?.toString() ?? "0",
      },
    };
  }
}

export const billingService = new BillingService();
