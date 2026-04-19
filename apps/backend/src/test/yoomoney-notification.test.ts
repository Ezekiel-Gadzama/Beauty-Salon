import { describe, it, expect } from "vitest";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../config/logger.js";
import { handleYooMoneyNotification } from "../modules/payments/yoomoney.webhook.js";

describe("handleYooMoneyNotification", () => {
  it("returns 400 without operation_id", async () => {
    const env = loadEnv();
    const logger = createLogger(env);
    const out = await handleYooMoneyNotification({
      env,
      body: {},
      logger,
    });
    expect(out.status).toBe(400);
  });
});
