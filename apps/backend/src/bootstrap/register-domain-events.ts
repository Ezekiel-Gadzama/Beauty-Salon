import type { Logger } from "pino";
import { eventBus } from "../common/events.js";
import type { NotificationService } from "../modules/notifications/notification.service.js";
import { LoyaltyService } from "../modules/loyalty/loyalty.service.js";
import { StaffCommissionService } from "../modules/commission/staff-commission.service.js";
import type { RealtimeNotifier } from "../socket/notifier.js";
import type { RevenueAllocationService } from "../modules/monetization/revenue-allocation.service.js";

export function registerDomainEventHandlers(
  notifier: RealtimeNotifier,
  notifications: NotificationService,
  logger: Logger,
  revenueAllocation: RevenueAllocationService
): void {
  const loyalty = new LoyaltyService(logger);
  const commission = new StaffCommissionService(logger);

  eventBus.on("appointment.created", (payload) => {
    const p = payload as { tenantId: string; id: string; status: string };
    notifier.appointmentCreated(p.tenantId, { id: p.id, status: p.status });
    notifier.dashboardStats(p.tenantId, { event: "appointment_created" });
    void notifications.dispatch({
      tenantId: p.tenantId,
      channel: "appointment",
      title: "New appointment",
      body: `Appointment ${p.id}`,
      meta: p,
    });
  });

  eventBus.on("appointment.updated", (payload) => {
    const p = payload as { tenantId: string; id: string; status: string };
    notifier.appointmentUpdated(p.tenantId, { id: p.id, status: p.status });
  });

  eventBus.on("appointment.completed", (payload) => {
    void loyalty.onAppointmentCompleted(payload);
    void commission.recordForCompletedAppointment(payload);
  });

  eventBus.on("order.created", (payload) => {
    const p = payload as { tenantId: string; id: string; status?: string };
    notifier.orderCreated(p.tenantId, { id: p.id, status: p.status });
    notifier.dashboardStats(p.tenantId, { event: "order_created" });
    void notifications.dispatch({
      tenantId: p.tenantId,
      channel: "order",
      title: "New order",
      body: `Order ${p.id}`,
      meta: p,
    });
  });

  eventBus.on("order.paid", (payload) => {
    const p = payload as { tenantId: string; orderId: string };
    notifier.orderCreated(p.tenantId, { id: p.orderId, paid: true });
    notifier.dashboardStats(p.tenantId, { event: "order_paid" });
    void notifications.dispatch({
      tenantId: p.tenantId,
      channel: "order",
      title: "Payment received",
      body: `Order ${p.orderId}`,
      meta: p,
    });
    void revenueAllocation.recordForOrder(p.orderId);
  });

  logger.info("domain event handlers registered");
}
