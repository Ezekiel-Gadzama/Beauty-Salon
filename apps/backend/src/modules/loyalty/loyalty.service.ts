import { AppointmentStatus } from "@prisma/client";
import type { Logger } from "pino";
import { prisma } from "../../lib/prisma.js";

export class LoyaltyService {
  constructor(private readonly logger: Logger) {}

  async onAppointmentCompleted(payload: unknown): Promise<void> {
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

    const points = Math.max(1, Math.round(Number(appt.service.price)));

    await prisma.$transaction(async (tx) => {
      const account = await tx.loyaltyAccount.upsert({
        where: { customerId: appt.customerId },
        create: {
          customerId: appt.customerId,
          points,
        },
        update: {
          points: { increment: points },
        },
      });

      await tx.loyaltyTransaction.create({
        data: {
          accountId: account.id,
          delta: points,
          reason: "APPOINTMENT_COMPLETED",
          appointmentId: appt.id,
        },
      });
    });

    this.logger.debug({ appointmentId: appt.id, points }, "loyalty points awarded");
  }
}
