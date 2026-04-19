import { prisma } from "../../lib/prisma.js";
import type { DemandForecastService } from "./demand-forecast.service.js";

/**
 * Period comparisons and rough counterfactuals for trust dashboards (aggregates only).
 */
export class RevenueImpactService {
  constructor(private readonly demand: DemandForecastService) {}

  async compareRevenuePeriods(
    tenantId: string,
    currentStart: Date,
    currentEnd: Date,
    previousStart: Date,
    previousEnd: Date
  ) {
    const [cur, prev] = await Promise.all([
      prisma.revenueAllocation.aggregate({
        where: { tenantId, createdAt: { gte: currentStart, lte: currentEnd } },
        _sum: { grossAmount: true, netSalonRevenue: true, platformCut: true },
        _count: true,
      }),
      prisma.revenueAllocation.aggregate({
        where: { tenantId, createdAt: { gte: previousStart, lte: previousEnd } },
        _sum: { grossAmount: true, netSalonRevenue: true, platformCut: true },
        _count: true,
      }),
    ]);

    const cg = Number(cur._sum.grossAmount ?? 0);
    const pg = Number(prev._sum.grossAmount ?? 0);
    const deltaPct = pg > 0 ? Math.round(((cg - pg) / pg) * 1000) / 10 : null;

    return {
      current: {
        settlements: cur._count,
        grossRevenue: cur._sum.grossAmount?.toString() ?? "0",
        netSalonRevenue: cur._sum.netSalonRevenue?.toString() ?? "0",
        platformCommission: cur._sum.platformCut?.toString() ?? "0",
      },
      previous: {
        settlements: prev._count,
        grossRevenue: prev._sum.grossAmount?.toString() ?? "0",
        netSalonRevenue: prev._sum.netSalonRevenue?.toString() ?? "0",
        platformCommission: prev._sum.platformCut?.toString() ?? "0",
      },
      grossDeltaPercent: deltaPct,
    };
  }

  /**
   * If uptake of recommendations improved by `uptakePercent`, rough gross lift using current baseline.
   */
  async counterfactualUplift(tenantId: string, uptakePercent = 10) {
    const proj = await this.demand.projectedNext7Days(tenantId);
    const baseline = proj.series.reduce((s, x) => s + x.expectedAppointments, 0);
    const avgOrder = await prisma.revenueAllocation.aggregate({
      where: { tenantId },
      _avg: { grossAmount: true },
    });
    const avgGross = Number(avgOrder._avg.grossAmount ?? 0);
    const extraAppts = (baseline * uptakePercent) / 100;
    const estimatedExtraGross = extraAppts * avgGross;

    return {
      uptakePercent,
      projectedAppointments7d: Math.round(baseline * 10) / 10,
      assumedAvgGrossPerSettlement: avgGross.toFixed(2),
      estimatedGrossUplift: estimatedExtraGross.toFixed(2),
      note: "Illustrative only — uses historical averages.",
    };
  }
}
