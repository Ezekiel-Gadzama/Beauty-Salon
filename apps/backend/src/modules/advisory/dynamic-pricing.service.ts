import { prisma } from "../../lib/prisma.js";
import type { DemandForecastService } from "./demand-forecast.service.js";

export type PricingSuggestion = {
  serviceId: string;
  name: string;
  currentPrice: string;
  suggestedPrice: string;
  deltaPercent: number;
  reason: string;
};

/**
 * Advisory price nudges from demand intensity — never persisted automatically.
 */
export class DynamicPricingService {
  constructor(private readonly demand: DemandForecastService) {}

  async suggestForTenant(tenantId: string): Promise<PricingSuggestion[]> {
    const heat = await this.demand.weekdayHourHeat(tenantId, 56);
    const intensity =
      heat.totalAppointments > 0
        ? heat.heatmap.reduce((s, h) => s + h.intensity, 0) /
          Math.max(1, heat.heatmap.length)
        : 0;

    const services = await prisma.service.findMany({
      where: { tenantId, isActive: true },
      orderBy: { name: "asc" },
      take: 20,
    });

    const out: PricingSuggestion[] = [];
    for (const s of services) {
      const price = s.price.toNumber();
      let delta = 0;
      let reason = "Demand neutral — hold price.";
      if (intensity > 0.55) {
        delta = 5;
        reason = "Above-average booking density — consider a small premium on peak services.";
      } else if (intensity < 0.25 && heat.totalAppointments > 5) {
        delta = -5;
        reason = "Softer demand pattern — promotional pricing may help fill capacity.";
      }

      const suggested = Math.max(0, price * (1 + delta / 100));
      out.push({
        serviceId: s.id,
        name: s.name,
        currentPrice: s.price.toString(),
        suggestedPrice: suggested.toFixed(2),
        deltaPercent: delta,
        reason,
      });
    }
    return out;
  }
}
