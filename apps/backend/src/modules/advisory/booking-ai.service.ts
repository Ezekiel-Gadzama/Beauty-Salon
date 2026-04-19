import type { Logger } from "pino";
import { PublicSalonService } from "../public-salon/public-salon.service.js";
import { prisma } from "../../lib/prisma.js";
import { rankSlots, type SlotCandidate } from "./slot-recommendation.engine.js";
import type { SchedulingAgentService } from "./scheduling-agent.service.js";

function utcDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDaysUtc(d: Date, n: number): Date {
  const x = new Date(d);
  x.setUTCDate(x.getUTCDate() + n);
  return x;
}

function parseNaturalHint(
  hint: string | undefined
): Partial<{ preferredTimeOfDay: "morning" | "afternoon" | "evening" }> {
  if (!hint) return {};
  const h = hint.toLowerCase();
  if (/\b(morning|am)\b/.test(h)) return { preferredTimeOfDay: "morning" };
  if (/\b(afternoon)\b/.test(h)) return { preferredTimeOfDay: "afternoon" };
  if (/\b(evening|pm|night)\b/.test(h)) return { preferredTimeOfDay: "evening" };
  return {};
}

export class BookingAIService {
  constructor(
    private readonly publicSalon: PublicSalonService,
    private readonly logger: Logger,
    private readonly schedulingAgent: SchedulingAgentService
  ) {}

  async suggestSlots(input: {
    tenantId: string;
    serviceId: string;
    staffId?: string | null;
    dateFrom?: string;
    dateTo?: string;
    preferredTimeOfDay?: "morning" | "afternoon" | "evening";
    naturalLanguageHint?: string;
    flexibilityDays?: number;
  }) {
    const hint = parseNaturalHint(input.naturalLanguageHint);
    const preferredTimeOfDay = input.preferredTimeOfDay ?? hint.preferredTimeOfDay;

    const service = await prisma.service.findFirst({
      where: { id: input.serviceId, tenantId: input.tenantId, isActive: true },
    });
    if (!service) {
      return {
        ok: false as const,
        code: "SERVICE_NOT_FOUND" as const,
        suggestions: [],
        cacheGeneration: this.schedulingAgent.getCacheGeneration(),
      };
    }

    const flex = Math.min(14, Math.max(1, input.flexibilityDays ?? 7));
    const from = input.dateFrom
      ? new Date(`${input.dateFrom}T00:00:00.000Z`)
      : new Date();
    from.setUTCHours(0, 0, 0, 0);
    let to = input.dateTo
      ? new Date(`${input.dateTo}T00:00:00.000Z`)
      : addDaysUtc(from, flex - 1);
    const maxSpan = addDaysUtc(from, 13);
    if (to > maxSpan) to = maxSpan;
    if (to < from) to = from;

    const staffIds = input.staffId
      ? [input.staffId]
      : (
          await prisma.staff.findMany({
            where: { tenantId: input.tenantId },
            select: { id: true },
          })
        ).map((s) => s.id);

    if (staffIds.length === 0) {
      return {
        ok: false as const,
        code: "NO_STAFF" as const,
        suggestions: [],
        cacheGeneration: this.schedulingAgent.getCacheGeneration(),
      };
    }

    const candidates: SlotCandidate[] = [];
    for (
      let d = new Date(from.getTime());
      d <= to;
      d = addDaysUtc(d, 1)
    ) {
      const dateStr = utcDateString(d);
      for (const staffId of staffIds) {
        try {
          const { slots } = await this.publicSalon.getAvailability({
            tenantId: input.tenantId,
            staffId,
            serviceId: input.serviceId,
            date: dateStr,
          });
          for (const startTime of slots) {
            candidates.push({
              startTime,
              staffId,
              serviceId: input.serviceId,
              date: dateStr,
            });
          }
        } catch (e) {
          this.logger.warn({ err: e, staffId, dateStr }, "booking_ai.availability_failed");
        }
      }
    }

    const ranked = await rankSlots(input.tenantId, candidates, {
      preferredStaffId: input.staffId,
      preferredTimeOfDay,
      maxResults: 5,
    });

    return {
      ok: true as const,
      service: {
        id: service.id,
        name: service.name,
        durationMinutes: service.durationMinutes,
        price: service.price.toString(),
      },
      preferredTimeOfDay: preferredTimeOfDay ?? null,
      suggestions: ranked.map((r) => ({
        startTime: r.startTime,
        staffId: r.staffId,
        serviceId: r.serviceId,
        date: r.date,
        score: r.score,
        reasons: r.reasons,
        bookPayload: {
          staffId: r.staffId,
          serviceId: r.serviceId,
          startTime: r.startTime,
        },
      })),
      cacheGeneration: this.schedulingAgent.getCacheGeneration(),
    };
  }
}
