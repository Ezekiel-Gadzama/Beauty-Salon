import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/async-handler.js";
import { AppError } from "../../common/errors.js";
import { publicLimiter } from "../../middlewares/rate-limit.js";
import { resolveTenantMiddleware } from "../../middlewares/resolve-tenant.js";
import type { AppointmentService } from "../appointments/appointment.service.js";
import { PublicSalonService } from "./public-salon.service.js";
import type { Logger } from "pino";

export function createPublicSalonRouter(
  appointmentService: AppointmentService,
  logger: Logger
): Router {
  const r = Router({ mergeParams: true });
  const publicSalon = new PublicSalonService(logger);

  r.use(publicLimiter);
  r.use(resolveTenantMiddleware());

  r.get(
    "/meta",
    asyncHandler(async (req, res) => {
      const ctx = req.tenantContext;
      if (!ctx) throw new AppError(500, "Tenant context missing", "INTERNAL");
      const meta = await publicSalon.getMeta(ctx.slug, ctx.tenantId);
      if (!meta) throw new AppError(404, "Salon not found", "NOT_FOUND");
      res.setHeader("Cache-Control", "public, max-age=60, s-maxage=120");
      res.json(meta);
    })
  );

  r.get(
    "/services",
    asyncHandler(async (req, res) => {
      const ctx = req.tenantContext;
      if (!ctx) throw new AppError(500, "Tenant context missing", "INTERNAL");
      const out = await publicSalon.listServices(ctx.slug, ctx.tenantId);
      res.setHeader("Cache-Control", "public, max-age=30, s-maxage=60");
      res.json(out);
    })
  );

  r.get(
    "/staff",
    asyncHandler(async (req, res) => {
      const ctx = req.tenantContext;
      if (!ctx) throw new AppError(500, "Tenant context missing", "INTERNAL");
      const out = await publicSalon.listStaff(ctx.slug, ctx.tenantId);
      res.setHeader("Cache-Control", "public, max-age=30, s-maxage=60");
      res.json(out);
    })
  );

  const availabilityQuery = z.object({
    staffId: z.string().min(1),
    serviceId: z.string().min(1),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  });

  r.get(
    "/availability",
    asyncHandler(async (req, res) => {
      const ctx = req.tenantContext;
      if (!ctx) throw new AppError(500, "Tenant context missing", "INTERNAL");
      const q = availabilityQuery.parse(req.query);
      const out = await publicSalon.getAvailability({
        tenantId: ctx.tenantId,
        staffId: q.staffId,
        serviceId: q.serviceId,
        date: q.date,
      });
      res.setHeader("Cache-Control", "public, max-age=15");
      res.json(out);
    })
  );

  const bookBody = z.object({
    email: z.string().email(),
    phone: z.string().max(40).optional().nullable(),
    staffId: z.string().min(1),
    serviceId: z.string().min(1),
    startTime: z.string().datetime(),
  });

  const waitlistBody = z.object({
    email: z.string().email(),
    serviceId: z.string().min(1),
    staffId: z.string().optional().nullable(),
    preferredWindowStart: z.string().datetime(),
    preferredWindowEnd: z.string().datetime(),
  });

  r.post(
    "/waitlist",
    asyncHandler(async (req, res) => {
      const ctx = req.tenantContext;
      if (!ctx) throw new AppError(500, "Tenant context missing", "INTERNAL");
      const body = waitlistBody.parse(req.body);
      const out = await publicSalon.joinWaitlist(ctx.tenantId, {
        email: body.email,
        serviceId: body.serviceId,
        staffId: body.staffId,
        preferredWindowStart: new Date(body.preferredWindowStart),
        preferredWindowEnd: new Date(body.preferredWindowEnd),
      });
      res.status(201).json(out);
    })
  );

  r.post(
    "/bookings",
    asyncHandler(async (req, res) => {
      const ctx = req.tenantContext;
      if (!ctx) throw new AppError(500, "Tenant context missing", "INTERNAL");
      const body = bookBody.parse(req.body);
      const startTime = new Date(body.startTime);
      const appt = await appointmentService.createGuestBooking(ctx.tenantId, {
        email: body.email,
        phone: body.phone,
        staffId: body.staffId,
        serviceId: body.serviceId,
        startTime,
      });
      res.status(201).json({
        id: appt.id,
        startTime: appt.startTime.toISOString(),
        endTime: appt.endTime.toISOString(),
        status: appt.status,
      });
    })
  );

  return r;
}
