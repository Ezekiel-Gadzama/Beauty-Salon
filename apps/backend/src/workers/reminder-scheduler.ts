import { AppointmentStatus, ReminderKind } from "@prisma/client";
import type { Logger } from "pino";
import { prisma } from "../lib/prisma.js";
import { eventBus } from "../common/events.js";

async function sendReminder(
  logger: Logger,
  appointmentId: string,
  kind: ReminderKind
): Promise<void> {
  try {
    await prisma.reminderSent.create({
      data: { appointmentId, kind },
    });
  } catch {
    return;
  }
  eventBus.emit("reminder.sent", { appointmentId, kind });
  logger.info({ appointmentId, kind }, "reminder recorded");
}

async function scanReminders(logger: Logger): Promise<void> {
  const now = new Date();
  const in24hStart = new Date(now.getTime() + 23 * 60 * 60 * 1000);
  const in24hEnd = new Date(now.getTime() + 25 * 60 * 60 * 1000);
  const in2hStart = new Date(now.getTime() + 1 * 60 * 60 * 1000);
  const in2hEnd = new Date(now.getTime() + 3 * 60 * 60 * 1000);

  const base = {
    status: { in: [AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED] },
  };

  const for24 = await prisma.appointment.findMany({
    where: {
      ...base,
      startTime: { gte: in24hStart, lte: in24hEnd },
    },
    select: { id: true },
  });

  const for2 = await prisma.appointment.findMany({
    where: {
      ...base,
      startTime: { gte: in2hStart, lte: in2hEnd },
    },
    select: { id: true },
  });

  for (const a of for24) {
    await sendReminder(logger, a.id, ReminderKind.REMINDER_24H);
  }
  for (const a of for2) {
    await sendReminder(logger, a.id, ReminderKind.REMINDER_2H);
  }
}

/** Single-node friendly scheduler; idempotent via `ReminderSent`. Swap for BullMQ workers when scaling out. */
export function startReminderScheduler(logger: Logger): () => void {
  if (process.env.REMINDER_WORKER_ENABLED === "false") {
    return () => undefined;
  }
  const id = setInterval(() => {
    void scanReminders(logger);
  }, 60_000);
  void scanReminders(logger);
  return () => clearInterval(id);
}
