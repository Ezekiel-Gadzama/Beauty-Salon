import { Router } from "express";
import { z } from "zod";
import { OrderType, PaymentMethod } from "@prisma/client";
import type { OrderService } from "./order.service.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";

const createSchema = z.object({
  type: z.nativeEnum(OrderType),
  customerId: z.string().cuid().optional().nullable(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  idempotencyKey: z.string().min(8).max(128).optional(),
  referralCode: z.string().min(2).max(64).optional().nullable(),
  items: z
    .array(
      z.object({
        productId: z.string().cuid(),
        quantity: z.number().int().positive(),
      })
    )
    .min(1),
});

const listQuery = z.object({
  take: z.coerce.number().int().min(1).max(200).optional(),
  skip: z.coerce.number().int().min(0).optional(),
});

export function createOrderRouter(
  svc: OrderService,
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const r = Router();
  r.use(authMw.requireAuth);

  r.get(
    "/",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = listQuery.parse(req.query);
      const rows = await svc.list(req.user.tenantId, req.user, {
        take: q.take,
        skip: q.skip,
      });
      res.json({ orders: rows });
    })
  );

  r.post(
    "/",
    requireRole("ADMIN", "STAFF", "CUSTOMER"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = createSchema.parse(req.body);
      const order = await svc.create(req.user.tenantId, req.user, {
        ...body,
        idempotencyKey: body.idempotencyKey ?? null,
        referralCode: body.referralCode ?? null,
      });
      res.status(201).json(order);
    })
  );

  return r;
}
