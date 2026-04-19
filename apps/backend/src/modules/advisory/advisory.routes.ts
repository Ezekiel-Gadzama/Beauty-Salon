import { Router } from "express";
import { z } from "zod";
import type { Logger } from "pino";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import type { Env } from "../../config/env.js";
import type { BookingAIService } from "./booking-ai.service.js";
import type { SchedulingAgentService } from "./scheduling-agent.service.js";
import type { DemandForecastService } from "./demand-forecast.service.js";
import type { DynamicPricingService } from "./dynamic-pricing.service.js";
import type { RevenueImpactService } from "./revenue-impact.service.js";
import type { FeatureEngineeringService } from "./feature-engineering.service.js";
import type { MLDemandForecastService } from "./ml-demand-forecast.service.js";
import type { MLTrainingPipelineService } from "./ml-training-pipeline.service.js";

export type AdvisoryServices = {
  bookingAi: BookingAIService;
  schedulingAgent: SchedulingAgentService;
  demandForecast: DemandForecastService;
  dynamicPricing: DynamicPricingService;
  revenueImpact: RevenueImpactService;
  featureEngineering: FeatureEngineeringService;
  mlDemand: MLDemandForecastService;
  mlPipeline: MLTrainingPipelineService;
};

export function createAdvisoryRouter(
  env: Env,
  authMw: ReturnType<typeof createAuthMiddleware>,
  services: AdvisoryServices,
  logger: Logger
): Router {
  const r = Router();
  const staff = [authMw.requireAuth, requireRole("ADMIN", "STAFF")];

  const suggestBody = z.object({
    serviceId: z.string().min(1),
    staffId: z.string().optional().nullable(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    preferredTimeOfDay: z.enum(["morning", "afternoon", "evening"]).optional(),
    naturalLanguageHint: z.string().max(500).optional(),
    flexibilityDays: z.number().int().min(1).max(14).optional(),
  });

  r.post(
    "/booking/suggest",
    ...staff,
    asyncHandler(async (req, res) => {
      if (!env.BOOKING_AI_ENABLED) {
        throw new AppError(503, "Booking AI disabled", "FEATURE_DISABLED");
      }
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = suggestBody.parse(req.body);
      const out = await services.bookingAi.suggestSlots({
        tenantId: req.user.tenantId,
        serviceId: body.serviceId,
        staffId: body.staffId,
        dateFrom: body.dateFrom,
        dateTo: body.dateTo,
        preferredTimeOfDay: body.preferredTimeOfDay,
        naturalLanguageHint: body.naturalLanguageHint,
        flexibilityDays: body.flexibilityDays,
      });
      res.json(out);
    })
  );

  r.get(
    "/scheduling/gaps",
    ...staff,
    asyncHandler(async (req, res) => {
      if (!env.BOOKING_AI_ENABLED) {
        throw new AppError(503, "Booking AI disabled", "FEATURE_DISABLED");
      }
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = z
        .object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        })
        .parse(req.query);
      const [gaps, idle] = await Promise.all([
        services.schedulingAgent.analyzeGaps(req.user.tenantId, q.date),
        services.schedulingAgent.estimateIdleRevenueLoss(req.user.tenantId, q.date),
      ]);
      res.json({
        date: q.date,
        cacheGeneration: services.schedulingAgent.getCacheGeneration(),
        gaps,
        idleEstimate: idle,
      });
    })
  );

  r.get(
    "/insights",
    ...staff,
    asyncHandler(async (req, res) => {
      if (!env.AI_INSIGHTS_ENABLED) {
        throw new AppError(503, "AI insights disabled", "FEATURE_DISABLED");
      }
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const tenantId = req.user.tenantId;

      const now = new Date();
      const curEnd = new Date(now);
      const curStart = new Date(now);
      curStart.setUTCDate(curStart.getUTCDate() - 7);
      const prevEnd = new Date(curStart.getTime() - 1);
      const prevStart = new Date(prevEnd);
      prevStart.setUTCDate(prevStart.getUTCDate() - 7);

      const [heat, projection, pricing, periods, counterfactual, mlForecast, features] =
        await Promise.all([
          services.demandForecast.weekdayHourHeat(tenantId),
          services.demandForecast.projectedNext7Days(tenantId),
          services.dynamicPricing.suggestForTenant(tenantId),
          services.revenueImpact.compareRevenuePeriods(
            tenantId,
            curStart,
            curEnd,
            prevStart,
            prevEnd
          ),
          services.revenueImpact.counterfactualUplift(tenantId, 10),
          services.mlDemand.forecast7Day(tenantId),
          services.featureEngineering.buildTenantSnapshot(tenantId),
        ]);

      res.json({
        heat,
        projection,
        pricingSuggestions: pricing,
        revenuePeriods: periods,
        counterfactual,
        mlForecast,
        features,
      });
    })
  );

  r.get(
    "/ml/models",
    ...staff,
    asyncHandler(async (_req, res) => {
      const rows = await services.mlPipeline.listRegistry();
      res.json({ models: rows });
    })
  );

  r.post(
    "/ml/jobs",
    ...staff,
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      if (req.user.role !== "ADMIN") {
        throw new AppError(403, "Admin only", "FORBIDDEN");
      }
      const body = z.object({ modelName: z.string().min(1).max(80) }).parse(req.body);
      const job = await services.mlPipeline.enqueueStubJob(body.modelName);
      logger.info({ jobId: job.id, modelName: body.modelName }, "ml.job.enqueued");
      res.status(201).json({ job });
    })
  );

  return r;
}
