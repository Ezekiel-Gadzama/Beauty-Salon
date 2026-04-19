import { Router } from "express";
import type { AppointmentService } from "./appointment.service.js";
import {
  createAppointmentSchema,
  listAppointmentQuerySchema,
  patchAppointmentSchema,
} from "./appointment.dto.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { AppError } from "../../common/errors.js";

export function createAppointmentRouter(
  svc: AppointmentService,
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const r = Router();

  r.use(authMw.requireAuth);

  r.post(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = createAppointmentSchema.parse(req.body);
      const appt = await svc.create(req.user.tenantId, req.user, {
        ...body,
        startTime: new Date(body.startTime),
      });
      res.status(201).json(appt);
    })
  );

  r.get(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = listAppointmentQuerySchema.parse(req.query);
      const rows = await svc.list(req.user.tenantId, req.user, {
        staffId: q.staffId,
        from: q.from ? new Date(q.from) : undefined,
        to: q.to ? new Date(q.to) : undefined,
        take: q.take,
        skip: q.skip,
      });
      res.json({ appointments: rows });
    })
  );

  r.patch(
    "/:id",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = patchAppointmentSchema.parse(req.body);
      const updated = await svc.patch(req.user.tenantId, req.params.id, req.user, {
        status: body.status,
        startTime: body.startTime ? new Date(body.startTime) : undefined,
      });
      res.json(updated);
    })
  );

  return r;
}
