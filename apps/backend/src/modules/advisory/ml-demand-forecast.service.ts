import type { DemandForecastService } from "./demand-forecast.service.js";

/**
 * ML interface with statistical fallback — TensorFlow stays out of the request path.
 */
export class MLDemandForecastService {
  constructor(private readonly statistical: DemandForecastService) {}

  async forecast7Day(tenantId: string, _modelVersion?: string) {
    const statistical = await this.statistical.projectedNext7Days(tenantId);
    return {
      source: "statistical_fallback" as const,
      modelVersion: _modelVersion ?? null,
      ...statistical,
    };
  }
}
