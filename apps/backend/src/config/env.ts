import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_ACCESS_EXPIRES: z.string().default("15m"),
  JWT_REFRESH_EXPIRES: z.string().default("7d"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_CURRENCY: z.string().default("usd"),
  APP_BASE_URL: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  REDIS_URL: z.string().optional(),
  YOOMONEY_RECEIVER_WALLET: z.string().optional(),
  YOOMONEY_NOTIFICATION_SECRET: z.string().optional(),
  PAYMENT_ORDER_EXPIRY_MINUTES: z.coerce.number().default(1440),
  PLATFORM_ADMIN_ENABLED: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
  PLATFORM_JWT_SECRET: z.string().min(32).optional(),
  REMINDER_WORKER_ENABLED: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v !== "false"),
  BOOKING_AI_ENABLED: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v !== "false"),
  AI_INSIGHTS_ENABLED: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v !== "false"),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    console.error("Invalid environment:", parsed.error.flatten());
    throw new Error("Invalid environment variables");
  }
  return parsed.data;
}
