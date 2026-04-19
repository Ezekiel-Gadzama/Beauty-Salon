import express from "express";
import request from "supertest";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import Stripe from "stripe";
import { loadEnv } from "../config/env.js";
import { createLogger } from "../config/logger.js";
import { mountHttpApp } from "../bootstrap/httpApp.js";
import type { RealtimeNotifier } from "../socket/notifier.js";
import { prisma } from "../lib/prisma.js";

/** Supertest + Postgres. GitHub Actions sets CI=true; locally use RUN_DB_INTEGRATION=1 with Docker Postgres + migrate. */
const runIntegration =
  process.env.CI === "true" || process.env.RUN_DB_INTEGRATION === "1";

const noopNotifier: RealtimeNotifier = {
  appointmentCreated() {},
  appointmentUpdated() {},
  orderCreated() {},
  dashboardStats() {},
  messagePosted() {},
};

function createTestApp() {
  const env = loadEnv();
  const app = express();
  const logger = createLogger(env);
  mountHttpApp(app, env, logger, noopNotifier);
  return { app, env };
}

async function deleteTenantData(tenantId: string) {
  await prisma.appointment.deleteMany({ where: { tenantId } });
  await prisma.order.deleteMany({ where: { tenantId } });
  await prisma.product.deleteMany({ where: { tenantId } });
  await prisma.service.deleteMany({ where: { tenantId } });
  await prisma.subscription.deleteMany({ where: { tenantId } });
  await prisma.user.deleteMany({ where: { tenantId } });
  await prisma.tenant.deleteMany({ where: { id: tenantId } });
}

describe.skipIf(!runIntegration)("integration (HTTP + DB)", () => {
  const { app, env } = createTestApp();
  let tenantAId: string;
  let tenantBId: string;
  let adminAToken: string;
  let adminBToken: string;
  let slugA: string;
  let slugB: string;
  let staffIdA: string;
  let customerIdA: string;
  let serviceIdA: string;
  let productIdA: string;

  beforeAll(async () => {
    await prisma.$connect();
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    slugA = `salon-a-${suffix}`;
    slugB = `salon-b-${suffix}`;

    const regA = await request(app).post("/auth/register").send({
      tenantName: "Salon A",
      slug: slugA,
      email: `admin-a-${suffix}@test.local`,
      password: "password123",
    });
    expect(regA.status).toBe(201);
    tenantAId = regA.body.tenant.id as string;
    adminAToken = regA.body.accessToken as string;

    const regB = await request(app).post("/auth/register").send({
      tenantName: "Salon B",
      slug: slugB,
      email: `admin-b-${suffix}@test.local`,
      password: "password123",
    });
    expect(regB.status).toBe(201);
    tenantBId = regB.body.tenant.id as string;
    adminBToken = regB.body.accessToken as string;

    const staffRes = await request(app)
      .post("/staff")
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({
        email: `staff-a-${suffix}@test.local`,
        password: "password123",
      });
    expect(staffRes.status).toBe(201);
    staffIdA = staffRes.body.id as string;

    const custRes = await request(app).post("/auth/register/customer").send({
      tenantSlug: slugA,
      email: `cust-a-${suffix}@test.local`,
      password: "password123",
    });
    expect(custRes.status).toBe(201);

    const customers = await request(app)
      .get("/customers")
      .set("Authorization", `Bearer ${adminAToken}`);
    expect(customers.status).toBe(200);
    const cust = customers.body.customers.find(
      (c: { user: { email: string } }) => c.user.email === `cust-a-${suffix}@test.local`
    );
    expect(cust).toBeTruthy();
    customerIdA = cust.id as string;

    const svcRes = await request(app)
      .post("/services")
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({
        name: `Haircut-${suffix}`,
        durationMinutes: 60,
        price: 50,
      });
    expect(svcRes.status).toBe(201);
    serviceIdA = svcRes.body.id as string;

    const prodRes = await request(app)
      .post("/products")
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({
        name: `Shampoo-${suffix}`,
        price: 10,
        stock: 5,
      });
    expect(prodRes.status).toBe(201);
    productIdA = prodRes.body.id as string;
  });

  afterAll(async () => {
    await prisma.stripeEvent.deleteMany({
      where: { id: { startsWith: "evt_test_integration_" } },
    });
    await deleteTenantData(tenantAId);
    await deleteTenantData(tenantBId);
    await prisma.$disconnect();
  });

  it("rejects overlapping appointments for the same staff (concurrent create)", async () => {
    const base = new Date();
    base.setUTCDate(base.getUTCDate() + 1);
    base.setUTCHours(14, 0, 0, 0);
    const body = {
      customerId: customerIdA,
      staffId: staffIdA,
      serviceId: serviceIdA,
      startTime: base.toISOString(),
    };
    const [a, b] = await Promise.all([
      request(app).post("/appointments").set("Authorization", `Bearer ${adminAToken}`).send(body),
      request(app).post("/appointments").set("Authorization", `Bearer ${adminAToken}`).send(body),
    ]);
    const codes = [a.status, b.status].sort();
    expect(codes).toContain(201);
    expect(codes).toContain(409);
  });

  it("allows back-to-back appointments (boundary touch)", async () => {
    const start1 = new Date();
    start1.setUTCDate(start1.getUTCDate() + 2);
    start1.setUTCHours(9, 0, 0, 0);
    const start2 = new Date(start1.getTime() + 60 * 60 * 1000);
    const r1 = await request(app)
      .post("/appointments")
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({
        customerId: customerIdA,
        staffId: staffIdA,
        serviceId: serviceIdA,
        startTime: start1.toISOString(),
      });
    const r2 = await request(app)
      .post("/appointments")
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({
        customerId: customerIdA,
        staffId: staffIdA,
        serviceId: serviceIdA,
        startTime: start2.toISOString(),
      });
    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
  });

  it("does not oversell inventory under concurrent POS orders", async () => {
    const attempts = 8;
    const results = await Promise.all(
      Array.from({ length: attempts }, () =>
        request(app)
          .post("/orders")
          .set("Authorization", `Bearer ${adminAToken}`)
          .send({
            type: "POS",
            paymentMethod: "CASH",
            items: [{ productId: productIdA, quantity: 1 }],
          })
      )
    );
    const ok = results.filter((r) => r.status === 201).length;
    const conflict = results.filter((r) => r.status === 409).length;
    expect(ok).toBe(5);
    expect(conflict).toBe(3);
    const row = await prisma.product.findUniqueOrThrow({ where: { id: productIdA } });
    expect(row.stock).toBe(0);
  });

  it("returns 404 when patching another tenant appointment", async () => {
    const start = new Date();
    start.setUTCDate(start.getUTCDate() + 3);
    start.setUTCHours(11, 0, 0, 0);
    const created = await request(app)
      .post("/appointments")
      .set("Authorization", `Bearer ${adminAToken}`)
      .send({
        customerId: customerIdA,
        staffId: staffIdA,
        serviceId: serviceIdA,
        startTime: start.toISOString(),
      });
    expect(created.status).toBe(201);
    const apptId = created.body.id as string;

    const cross = await request(app)
      .patch(`/appointments/${apptId}`)
      .set("Authorization", `Bearer ${adminBToken}`)
      .send({ status: "CONFIRMED" });
    expect(cross.status).toBe(404);
  });

  it("invalidates access token after logout", async () => {
    const suffix = `${Date.now()}`;
    const reg = await request(app).post("/auth/register").send({
      tenantName: "Logout test",
      slug: `logout-${suffix}`,
      email: `logout-admin-${suffix}@test.local`,
      password: "password123",
    });
    expect(reg.status).toBe(201);
    const tid = reg.body.tenant.id as string;
    const token = reg.body.accessToken as string;

    const out = await request(app)
      .post("/auth/logout")
      .set("Authorization", `Bearer ${token}`);
    expect(out.status).toBe(204);

    const blocked = await request(app)
      .get("/products")
      .set("Authorization", `Bearer ${token}`);
    expect(blocked.status).toBe(401);

    await deleteTenantData(tid);
  });

  it("Stripe webhook: idempotent duplicate event id", async () => {
    const stripe = new Stripe(env.STRIPE_SECRET_KEY!, { typescript: true });
    const event = {
      id: "evt_test_integration_dup_1",
      object: "event",
      api_version: "2024-06-20",
      type: "billing_portal.configuration.created",
      data: { object: { id: "bpc_test" } },
    };
    const payload = JSON.stringify(event);
    const sig = stripe.webhooks.generateTestHeaderString({
      payload,
      secret: env.STRIPE_WEBHOOK_SECRET!,
    });

    const r1 = await request(app)
      .post("/billing/webhook")
      .set("Stripe-Signature", sig)
      .set("Content-Type", "application/json")
      .send(Buffer.from(payload, "utf8"));
    expect(r1.status).toBe(200);

    const r2 = await request(app)
      .post("/billing/webhook")
      .set("Stripe-Signature", sig)
      .set("Content-Type", "application/json")
      .send(Buffer.from(payload, "utf8"));
    expect(r2.status).toBe(200);
    expect(String(r2.body.message)).toMatch(/duplicate/i);
  });
});
