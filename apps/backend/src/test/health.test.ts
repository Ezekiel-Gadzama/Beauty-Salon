import express from "express";
import request from "supertest";
import { describe, it, expect } from "vitest";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../config/logger.js";
import { mountHttpApp } from "../bootstrap/httpApp.js";
import type { RealtimeNotifier } from "../socket/notifier.js";

const noopNotifier: RealtimeNotifier = {
  appointmentCreated() {},
  appointmentUpdated() {},
  orderCreated() {},
  dashboardStats() {},
  messagePosted() {},
};

describe("GET /health", () => {
  it("returns ok", async () => {
    const env = loadEnv();
    const app = express();
    const logger = createLogger(env);
    mountHttpApp(app, env, logger, noopNotifier);
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });
});
