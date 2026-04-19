import { z } from "zod";

export const createAppointmentSchema = z.object({
  customerId: z.string().cuid(),
  staffId: z.string().cuid(),
  serviceId: z.string().cuid(),
  startTime: z.string().datetime(),
});

export const patchAppointmentSchema = z.object({
  status: z
    .enum(["PENDING", "CONFIRMED", "COMPLETED", "CANCELLED"])
    .optional(),
  startTime: z.string().datetime().optional(),
});

export const listAppointmentQuerySchema = z.object({
  staffId: z.string().cuid().optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  take: z.coerce.number().int().min(1).max(200).optional(),
  skip: z.coerce.number().int().min(0).optional(),
});
