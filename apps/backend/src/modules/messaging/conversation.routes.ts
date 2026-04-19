import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import type { ConversationService } from "./conversation.service.js";

export function createConversationRouter(
  svc: ConversationService,
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const r = Router();
  r.use(authMw.requireAuth);

  r.post(
    "/",
    requireRole("ADMIN", "STAFF"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = z
        .object({
          customerId: z.string().cuid(),
          staffId: z.string().cuid().optional().nullable(),
        })
        .parse(req.body);
      const conv = await svc.openOrCreate(req.user.tenantId, body.customerId, body.staffId);
      res.status(201).json(conv);
    })
  );

  r.get(
    "/",
    requireRole("ADMIN", "STAFF"),
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = z
        .object({
          take: z.coerce.number().optional(),
          skip: z.coerce.number().optional(),
        })
        .parse(req.query);
      const rows = await svc.listForTenant(req.user.tenantId, q.take, q.skip);
      res.json({ conversations: rows });
    })
  );

  r.get(
    "/:conversationId/messages",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const q = z
        .object({
          take: z.coerce.number().optional(),
          skip: z.coerce.number().optional(),
        })
        .parse(req.query);
      const rows = await svc.messages(req.params.conversationId, req.user.tenantId, q.take, q.skip);
      res.json({ messages: rows });
    })
  );

  r.post(
    "/:conversationId/messages",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = z.object({ body: z.string().min(1).max(8000) }).parse(req.body);
      const msg = await svc.postMessage(req.user.tenantId, req.params.conversationId, req.user, body.body);
      res.status(201).json(msg);
    })
  );

  r.post(
    "/messages/:messageId/flag",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const body = z.object({ reason: z.string().min(1).max(500) }).parse(req.body);
      const flag = await svc.flagForModeration(req.params.messageId, req.user.tenantId, body.reason);
      res.status(201).json(flag);
    })
  );

  return r;
}
