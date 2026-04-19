import { prisma } from "../../lib/prisma.js";
import { AppointmentStatus } from "@prisma/client";

export type SlotCandidate = {
  startTime: string;
  staffId: string;
  serviceId: string;
  date: string;
};

export type RankedSlot = SlotCandidate & {
  score: number;
  reasons: string[];
};

function hourUTC(iso: string): number {
  return new Date(iso).getUTCHours();
}

function matchesTimeOfDay(
  iso: string,
  pref: "morning" | "afternoon" | "evening" | undefined
): boolean {
  if (!pref) return true;
  const h = hourUTC(iso);
  if (pref === "morning") return h >= 6 && h < 12;
  if (pref === "afternoon") return h >= 12 && h < 17;
  return h >= 17 || h < 6;
}

/**
 * Rule-based ranking: earliest slots, preferred staff, light historical popularity by hour.
 */
export async function rankSlots(
  tenantId: string,
  candidates: SlotCandidate[],
  opts: {
    preferredStaffId?: string | null;
    preferredTimeOfDay?: "morning" | "afternoon" | "evening";
    maxResults?: number;
  }
): Promise<RankedSlot[]> {
  if (candidates.length === 0) return [];

  const since = new Date();
  since.setUTCDate(since.getUTCDate() - 42);
  const appts = await prisma.appointment.findMany({
    where: {
      tenantId,
      status: { not: AppointmentStatus.CANCELLED },
      startTime: { gte: since },
    },
    select: { startTime: true },
  });
  const hourCounts = new Map<number, number>();
  for (const a of appts) {
    const h = a.startTime.getUTCHours();
    hourCounts.set(h, (hourCounts.get(h) ?? 0) + 1);
  }
  const maxH = Math.max(1, ...hourCounts.values());

  const filtered = candidates.filter((c) =>
    matchesTimeOfDay(c.startTime, opts.preferredTimeOfDay)
  );
  const list = filtered.length > 0 ? filtered : candidates;

  const scored: RankedSlot[] = list.map((c) => {
    const reasons: string[] = [];
    const t = new Date(c.startTime).getTime();
    const earliestBonus = 1_000_000_000_000 - t;
    let score = earliestBonus / 1e12;

    if (opts.preferredStaffId && c.staffId === opts.preferredStaffId) {
      score += 50;
      reasons.push("preferred_staff");
    }

    const h = hourUTC(c.startTime);
    const pop = (hourCounts.get(h) ?? 0) / maxH;
    score += pop * 8;
    if (pop > 0.6) reasons.push("popular_hour");

    return { ...c, score, reasons };
  });

  scored.sort((a, b) => b.score - a.score);
  const max = opts.maxResults ?? 5;
  return scored.slice(0, max);
}
