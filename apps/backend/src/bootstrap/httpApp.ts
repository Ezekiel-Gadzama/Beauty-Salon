import express, { type Application } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import type { Logger } from "pino";
import type { Env } from "../config/env.js";
import { errorMiddleware } from "../common/async-handler.js";
import { createAuthMiddleware } from "../middlewares/auth.js";
import { apiLimiter, webhookLimiter } from "../middlewares/rate-limit.js";
import { AuthService } from "../modules/auth/auth.service.js";
import { AuthController } from "../modules/auth/auth.controller.js";
import { createAuthRouter } from "../modules/auth/auth.routes.js";
import { createTenantRouter } from "../modules/tenants/tenant.routes.js";
import { AppointmentService } from "../modules/appointments/appointment.service.js";
import { createAppointmentRouter } from "../modules/appointments/appointment.routes.js";
import { OrderService } from "../modules/orders/order.service.js";
import { createOrderRouter } from "../modules/orders/order.routes.js";
import { createServiceRouter } from "../modules/services/service.routes.js";
import { createProductRouter } from "../modules/products/product.routes.js";
import { createCustomerRouter } from "../modules/customers/customer.routes.js";
import { createStaffRouter } from "../modules/staff/staff.routes.js";
import { createReportRouter } from "../modules/reports/report.routes.js";
import { createBillingRouter } from "../modules/billing/billing.routes.js";
import { createBillingSummaryRouter } from "../modules/monetization/billing.routes.js";
import type { RealtimeNotifier } from "../socket/notifier.js";
import { handleStripeWebhook } from "../modules/billing/stripe.webhook.js";
import { clientRegionMiddleware } from "../middlewares/client-region.js";
import { createPaymentOptionsRouter } from "../modules/payments/payment.routes.js";
import { createPaymentAdminRouter } from "../modules/payments/payment-admin.routes.js";
import { handleYooMoneyNotification } from "../modules/payments/yoomoney.webhook.js";
import { createPublicSalonRouter } from "../modules/public-salon/public.routes.js";
import { createPlatformRouter } from "../modules/platform/platform.routes.js";
import { createConversationRouter } from "../modules/messaging/conversation.routes.js";
import { ConversationService } from "../modules/messaging/conversation.service.js";
import { createTenantTaxRouter } from "../modules/tax/tenant-tax.routes.js";
import {
  EmailNotificationProvider,
  NoopNotificationProvider,
  NotificationService,
  TelegramNotificationProvider,
} from "../modules/notifications/notification.service.js";
import { registerDomainEventHandlers } from "./register-domain-events.js";
import { RevenueAllocationService } from "../modules/monetization/revenue-allocation.service.js";
import { PublicSalonService } from "../modules/public-salon/public-salon.service.js";
import { BookingAIService } from "../modules/advisory/booking-ai.service.js";
import { SchedulingAgentService } from "../modules/advisory/scheduling-agent.service.js";
import { DemandForecastService } from "../modules/advisory/demand-forecast.service.js";
import { DynamicPricingService } from "../modules/advisory/dynamic-pricing.service.js";
import { RevenueImpactService } from "../modules/advisory/revenue-impact.service.js";
import { FeatureEngineeringService } from "../modules/advisory/feature-engineering.service.js";
import { MLDemandForecastService } from "../modules/advisory/ml-demand-forecast.service.js";
import { MLTrainingPipelineService } from "../modules/advisory/ml-training-pipeline.service.js";
import { createAdvisoryRouter } from "../modules/advisory/advisory.routes.js";

export function mountHttpApp(
  app: Application,
  env: Env,
  logger: Logger,
  notifier: RealtimeNotifier
): void {
  const authMw = createAuthMiddleware(env);
  const authService = new AuthService(env);
  const authController = new AuthController(authService);

  const appointmentService = new AppointmentService(logger);
  const revenueAllocationService = new RevenueAllocationService(logger);
  const orderService = new OrderService(env, revenueAllocationService);
  const conversationService = new ConversationService(notifier);

  const schedulingAgentService = new SchedulingAgentService(logger);
  const publicSalonForAdvisory = new PublicSalonService(logger);
  const bookingAIService = new BookingAIService(
    publicSalonForAdvisory,
    logger,
    schedulingAgentService
  );
  const demandForecastService = new DemandForecastService();
  const dynamicPricingService = new DynamicPricingService(demandForecastService);
  const revenueImpactService = new RevenueImpactService(demandForecastService);
  const featureEngineeringService = new FeatureEngineeringService();
  const mlDemandForecastService = new MLDemandForecastService(demandForecastService);
  const mlTrainingPipelineService = new MLTrainingPipelineService();

  const notificationService = new NotificationService(
    [
      new EmailNotificationProvider(),
      new TelegramNotificationProvider(),
      new NoopNotificationProvider("vk"),
      new NoopNotificationProvider("max"),
    ],
    notifier,
    logger
  );
  registerDomainEventHandlers(notifier, notificationService, logger, revenueAllocationService);

  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    const start = Date.now();
    res.on("finish", () => {
      logger.info(
        {
          method: req.method,
          url: req.url,
          status: res.statusCode,
          ms: Date.now() - start,
        },
        "http"
      );
    });
    next();
  });
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(",").map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(clientRegionMiddleware);

  app.post(
    "/billing/yoomoney/notification",
    webhookLimiter,
    express.urlencoded({ extended: true }),
    (req, res, next) => {
      void (async () => {
        const body = req.body as Record<string, string>;
        const out = await handleYooMoneyNotification({
          env,
          body,
          logger,
        });
        res.status(out.status).send(out.message);
      })().catch(next);
    }
  );

  app.post(
    "/billing/webhook",
    webhookLimiter,
    express.raw({ type: "application/json" }),
    (req, res, next) => {
      void (async () => {
        const raw = req.body as Buffer | undefined;
        if (!raw || !Buffer.isBuffer(raw)) {
          res.status(400).json({ message: "Expected raw body" });
          return;
        }
        const sig = req.headers["stripe-signature"];
        const out = await handleStripeWebhook({
          env,
          rawBody: raw,
          signature: typeof sig === "string" ? sig : undefined,
          logger,
          notifier,
        });
        res.status(out.status).json({ message: out.message });
      })().catch(next);
    }
  );

  app.use(express.json({ limit: "2mb" }));

  app.use("/public/:salonSlug", createPublicSalonRouter(appointmentService, logger));

  app.use(apiLimiter);

  app.get("/health", (_req, res) => {
    res.json({ ok: true, service: "beauty-salon-api" });
  });

  app.use("/auth", createAuthRouter(authController, authMw));
  app.use("/tenants", createTenantRouter(authMw));
  app.use("/appointments", createAppointmentRouter(appointmentService, authMw));
  app.use("/services", createServiceRouter(authMw));
  app.use("/products", createProductRouter(authMw));
  app.use("/customers", createCustomerRouter(authMw));
  app.use("/staff", createStaffRouter(authMw));
  app.use("/orders", createOrderRouter(orderService, authMw));
  app.use("/reports", createReportRouter(authMw));
  app.use("/billing", createBillingSummaryRouter(authMw));
  app.use("/billing", createBillingRouter(env, authMw));
  app.use("/payments", createPaymentOptionsRouter(env, authMw));
  app.use("/admin", createPaymentAdminRouter(authMw, notifier));
  app.use("/conversations", createConversationRouter(conversationService, authMw));
  app.use("/tax", createTenantTaxRouter(authMw));
  app.use("/platform", createPlatformRouter(env));
  app.use(
    "/ai",
    createAdvisoryRouter(
      env,
      authMw,
      {
        bookingAi: bookingAIService,
        schedulingAgent: schedulingAgentService,
        demandForecast: demandForecastService,
        dynamicPricing: dynamicPricingService,
        revenueImpact: revenueImpactService,
        featureEngineering: featureEngineeringService,
        mlDemand: mlDemandForecastService,
        mlPipeline: mlTrainingPipelineService,
      },
      logger
    )
  );

  app.use(errorMiddleware(logger));
}
