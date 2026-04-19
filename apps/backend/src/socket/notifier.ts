import type { Server } from "socket.io";

export interface RealtimeNotifier {
  appointmentCreated(tenantId: string, payload: unknown): void;
  appointmentUpdated(tenantId: string, payload: unknown): void;
  orderCreated(tenantId: string, payload: unknown): void;
  dashboardStats(tenantId: string, payload: unknown): void;
  messagePosted(tenantId: string, payload: unknown): void;
}

export function createNotifier(io: Server): RealtimeNotifier {
  const room = (tenantId: string) => `tenant:${tenantId}`;

  return {
    appointmentCreated(tenantId, payload) {
      io.to(room(tenantId)).emit("appointment:created", payload);
    },
    appointmentUpdated(tenantId, payload) {
      io.to(room(tenantId)).emit("appointment:updated", payload);
    },
    orderCreated(tenantId, payload) {
      io.to(room(tenantId)).emit("order:created", payload);
    },
    dashboardStats(tenantId, payload) {
      io.to(room(tenantId)).emit("dashboard:stats", payload);
    },
    messagePosted(tenantId, payload) {
      io.to(room(tenantId)).emit("message:posted", payload);
    },
  };
}
