import type { Logger } from "pino";
import { AppointmentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";
import { eventBus } from "../../common/events.js";

const WORK_END_HOUR_UTC = 20;

export type GapBlock = {
  staffId: string;
  start: string;
  end: string;
  minutes: number;
};

/**
 * Read-only scheduling analytics. Subscribes to domain events to bump a generation counter
 * so callers can correlate cached suggestions with fresh appointment data.
 */
export class SchedulingAgentService {
  private generation = 0;

  constructor(private readonly logger: Logger) {
    eventBus.on("appointment.created", () => this.bump("appointment.created"));
    eventBus.on("appointment.updated", () => this.bump("appointment.updated"));
    eventBus.on("appointment.completed", () => this.bump("appointment.completed"));
    eventBus.on("order.paid", () => this.bump("order.paid"));
  }

  private bump(source: string): void {
    this.generation += 1;
    this.logger.debug({ source, generation: this.generation }, "scheduling_agent.invalidate");
  }

  getCacheGeneration(): number {
    return this.generation;
  }

  /**
   * Finds idle gaps between appointments (30–240 minutes) for a calendar day (UTC date).
   */
  async analyzeGaps(tenantId: string, date: string): Promise<GapBlock[]> {
    const dayStart = new Date(`${date}T00:00:00.000Z`);
    const dayEnd = new Date(`${date}T23:59:59.999Z`);

    const staff = await prisma.staff.findMany({
      where: { tenantId },
      select: { id: true },
    });

    const gaps: GapBlock[] = [];

    for (const s of staff) {
      const rows = await prisma.appointment.findMany({
        where: {
          tenantId,
          staffId: s.id,
          status: { not: AppointmentStatus.CANCELLED },
          startTime: { gte: dayStart, lte: dayEnd },
        },
        orderBy: { startTime: "asc" },
        select: { startTime: true, endTime: true },
      });

      const workEnd = new Date(dayStart);
      workEnd.setUTCHours(WORK_END_HOUR_UTC, 0, 0, 0);

      let cursor = new Date(dayStart);
      for (const a of rows) {
        const gapMin = (a.startTime.getTime() - cursor.getTime()) / 60_000;
        if (gapMin >= 30 && gapMin <= 240) {
          gaps.push({
            staffId: s.id,
            start: cursor.toISOString(),
            end: a.startTime.toISOString(),
            minutes: Math.round(gapMin),
          });
        }
        if (a.endTime > cursor) cursor = new Date(a.endTime);
      }
      const tailMin = (workEnd.getTime() - cursor.getTime()) / 60_000;
      if (tailMin >= 30 && tailMin <= 240) {
        gaps.push({
          staffId: s.id,
          start: cursor.toISOString(),
          end: workEnd.toISOString(),
          minutes: Math.round(tailMin),
        });
      }
    }

    return gaps.sort((a, b) => b.minutes - a.minutes);
  }

  /**
   * Advisory: approximate revenue left on the table from idle gaps today (avg service price × gap hours).
   */
  async estimateIdleRevenueLoss(tenantId: string, date: string): Promise<{
    gapCount: number;
    idleMinutes: number;
    assumedHourlyRate: string;
    estimatedLoss: string;
  }> {
    const gaps = await this.analyzeGaps(tenantId, date);
    const idleMinutes = gaps.reduce((s, g) => s + g.minutes, 0);
    const services = await prisma.service.aggregate({
      where: { tenantId, isActive: true },
      _avg: { price: true },
    });
    const avg = services._avg.price?.toNumber() ?? 0;
    const duration = await prisma.service.findFirst({
      where: { tenantId, isActive: true },
      orderBy: { durationMinutes: "desc" },
      select: { durationMinutes: true },
    });
    const minutesPerSlot = Math.max(30, duration?.durationMinutes ?? 60);
    const slots = idleMinutes / minutesPerSlot;
    const estimated = slots * avg;

    return {
      gapCount: gaps.length,
      idleMinutes,
      assumedHourlyRate: avg.toFixed(2),
      estimatedLoss: estimated.toFixed(2),
    };
  }
}
