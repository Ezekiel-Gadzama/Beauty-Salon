import { prisma } from "./prisma.js";
import { AppError } from "../common/errors.js";
import { pricingService } from "../modules/monetization/pricing.service.js";

export async function assertCanAddStaff(tenantId: string): Promise<void> {
  const limits = await pricingService.getEffectivePlanLimits(tenantId);
  const count = await prisma.staff.count({ where: { tenantId } });
  if (count >= limits.maxStaff) {
    throw new AppError(402, "Staff limit reached for plan", "PLAN_LIMIT", {
      max: limits.maxStaff,
    });
  }
}

export async function assertMonthlyBookingBudget(tenantId: string): Promise<void> {
  const limits = await pricingService.getEffectivePlanLimits(tenantId);
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);
  const count = await prisma.appointment.count({
    where: { tenantId, createdAt: { gte: start } },
  });
  if (count >= limits.maxBookingsPerMonth) {
    throw new AppError(402, "Monthly booking limit reached", "PLAN_LIMIT", {
      max: limits.maxBookingsPerMonth,
    });
  }
}
