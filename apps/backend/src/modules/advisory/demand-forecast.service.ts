import { AppointmentStatus } from "@prisma/client";
import { prisma } from "../../lib/prisma.js";

const MS_DAY = 86_400_000;

/**
 * Statistical demand signals from appointment history (no ML in critical path).
 */
export class DemandForecastService {
  async weekdayHourHeat(tenantId: string, lookbackDays = 90) {
    const since = new Date(Date.now() - lookbackDays * MS_DAY);
    const rows = await prisma.appointment.findMany({
      where: {
        tenantId,
        status: { not: AppointmentStatus.CANCELLED },
        startTime: { gte: since },
      },
      select: { startTime: true },
    });

    const cells = new Map<string, number>();
    let max = 1;
    for (const r of rows) {
      const wd = r.startTime.getUTCDay();
      const hr = r.startTime.getUTCHours();
      const key = `${wd}-${hr}`;
      const n = (cells.get(key) ?? 0) + 1;
      cells.set(key, n);
      max = Math.max(max, n);
    }

    const heatmap = [...cells.entries()].map(([key, count]) => {
      const [weekday, hour] = key.split("-").map(Number);
      return { weekday, hour, count, intensity: count / max };
    });

    return { lookbackDays, totalAppointments: rows.length, heatmap };
  }

  /**
   * Simple 7-day projection: avg daily volume from last 28 days × weekday multipliers.
   */
  async projectedNext7Days(tenantId: string) {
    const since = new Date(Date.now() - 28 * MS_DAY);
    const rows = await prisma.appointment.findMany({
      where: {
        tenantId,
        status: { not: AppointmentStatus.CANCELLED },
        startTime: { gte: since },
      },
      select: { startTime: true },
    });

    const byWeekday = new Map<number, number>();
    for (const r of rows) {
      const wd = r.startTime.getUTCDay();
      byWeekday.set(wd, (byWeekday.get(wd) ?? 0) + 1);
    }

    const days = 7;
    const dailyAvg = rows.length / 28;
    const out: { date: string; weekday: number; expectedAppointments: number }[] = [];
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);

    for (let i = 0; i < days; i++) {
      const d = new Date(start.getTime() + i * MS_DAY);
      const wd = d.getUTCDay();
      const w = byWeekday.get(wd) ?? dailyAvg;
      const mult = dailyAvg > 0 ? w / (dailyAvg + 0.01) : 1;
      out.push({
        date: d.toISOString().slice(0, 10),
        weekday: wd,
        expectedAppointments: Math.round(dailyAvg * mult * 10) / 10,
      });
    }

    return { baselineDaily: Math.round(dailyAvg * 10) / 10, series: out };
  }
}
