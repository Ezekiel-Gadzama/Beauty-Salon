import { AppointmentStatus } from "@prisma/client";
import { Decimal } from "@prisma/client/runtime/library";
import type { Logger } from "pino";
import { prisma } from "../../lib/prisma.js";

export class StaffCommissionService {
  constructor(private readonly logger: Logger) {}

  async recordForCompletedAppointment(payload: unknown): Promise<void> {
    const p = payload as { tenantId?: string; appointmentId?: string };
    if (!p.tenantId || !p.appointmentId) return;

    const appt = await prisma.appointment.findFirst({
      where: {
        id: p.appointmentId,
        tenantId: p.tenantId,
        status: AppointmentStatus.COMPLETED,
      },
      include: { service: true },
    });
    if (!appt) return;

    const rules = await prisma.staffCommissionRule.findMany({
      where: {
        staffId: appt.staffId,
        OR: [{ serviceId: null }, { serviceId: appt.serviceId }],
      },
    });

    const specific = rules.find((r) => r.serviceId === appt.serviceId);
    const rule = specific ?? rules.find((r) => r.serviceId === null);
    if (!rule) return;

    let amount = new Decimal(0);
    const price = new Decimal(appt.service.price.toString());
    if (rule.percentOfService) {
      amount = price.mul(new Decimal(rule.percentOfService.toString())).div(100);
    } else if (rule.fixedAmount) {
      amount = new Decimal(rule.fixedAmount.toString());
    }
    if (amount.lte(0)) return;

    await prisma.staffCommissionLedger.upsert({
      where: { appointmentId: appt.id },
      create: {
        staffId: appt.staffId,
        appointmentId: appt.id,
        amount,
      },
      update: { amount },
    });

    this.logger.debug({ appointmentId: appt.id, commission: amount.toString() }, "staff commission recorded");
  }
}
