import http from "node:http";
import express from "express";
import { Server } from "socket.io";
import jwt from "jsonwebtoken";
import { TenantStatus } from "@prisma/client";
import { loadEnv } from "./config/env.js";
import { createLogger } from "./config/logger.js";
import { JWT_VERIFY_HS256 } from "./common/jwt-algorithms.js";
import { initSentry } from "./instrument/sentry.js";
import { prisma } from "./lib/prisma.js";
import { createNotifier } from "./socket/notifier.js";
import { mountHttpApp } from "./bootstrap/httpApp.js";
import { startPaymentExpirySweep } from "./modules/payments/payment-expiry.js";
import { startReminderScheduler } from "./workers/reminder-scheduler.js";
import type { JwtPayload } from "@beauty-salon/types";

const env = loadEnv();
const logger = createLogger(env);
initSentry(logger);

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: env.CORS_ORIGIN.split(",").map((s) => s.trim()),
    credentials: true,
  },
});

const notifier = createNotifier(io);

io.use(async (socket, next) => {
  try {
    const token =
      (socket.handshake.auth as { token?: string }).token ||
      (socket.handshake.headers.authorization?.startsWith("Bearer ")
        ? socket.handshake.headers.authorization.slice(7)
        : null);
    if (!token) {
      next(new Error("Unauthorized"));
      return;
    }
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, JWT_VERIFY_HS256) as JwtPayload;

    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { tokenVersion: true },
    });
    if (!user || user.tokenVersion !== payload.tokenVersion) {
      next(new Error("Unauthorized"));
      return;
    }

    const tenant = await prisma.tenant.findUnique({
      where: { id: payload.tenantId },
      select: { status: true },
    });
    if (!tenant || tenant.status === TenantStatus.SUSPENDED) {
      next(new Error("Unauthorized"));
      return;
    }

    socket.data.user = payload;
    socket.join(`tenant:${payload.tenantId}`);
    if (payload.role === "ADMIN") {
      socket.join(`role:${payload.tenantId}:admin`);
    }
    next();
  } catch {
    next(new Error("Unauthorized"));
  }
});

io.on("connection", (socket) => {
  logger.info({ socket: socket.id, user: socket.data.user?.sub }, "socket connected");
});

mountHttpApp(app, env, logger, notifier);

const stopExpiry = startPaymentExpirySweep(logger);
const stopReminders = startReminderScheduler(logger);

const port = env.PORT;
server.listen(port, () => {
  logger.info({ port }, "API listening");
});

process.on("SIGTERM", () => {
  stopExpiry();
  stopReminders();
});
