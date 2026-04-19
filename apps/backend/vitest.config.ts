import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    fileParallelism: false,
    env: {
      NODE_ENV: "test",
      DATABASE_URL:
        process.env.DATABASE_URL ??
        process.env.DATABASE_URL_TEST ??
        "postgresql://salon:salon@127.0.0.1:5432/salon_saas_test?schema=public",
      JWT_ACCESS_SECRET: "test-access-secret-minimum-32-characters-long",
      JWT_REFRESH_SECRET: "test-refresh-secret-minimum-32-characters-long",
      JWT_ACCESS_EXPIRES: "15m",
      JWT_REFRESH_EXPIRES: "7d",
      CORS_ORIGIN: "http://localhost:5173",
      STRIPE_CURRENCY: "usd",
      STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY ?? "sk_test_integration_placeholder_32chars",
      STRIPE_WEBHOOK_SECRET:
        process.env.STRIPE_WEBHOOK_SECRET ?? "whsec_test_integration_secret_32chars_min",
      YOOMONEY_RECEIVER_WALLET: process.env.YOOMONEY_RECEIVER_WALLET ?? "",
      YOOMONEY_NOTIFICATION_SECRET: process.env.YOOMONEY_NOTIFICATION_SECRET ?? "",
      PAYMENT_ORDER_EXPIRY_MINUTES: "1440",
    },
  },
});
