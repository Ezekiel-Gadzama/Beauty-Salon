import { Router } from "express";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { requireRole } from "../../middlewares/rbac.js";
import { AppError } from "../../common/errors.js";
import { billingService } from "./billing.service.js";

export function createBillingSummaryRouter(
  authMw: ReturnType<typeof createAuthMiddleware>
): Router {
  const r = Router();
  r.use(authMw.requireAuth, requireRole("ADMIN"));

  r.get(
    "/summary",
    asyncHandler(async (req, res) => {
      if (!req.user) throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      const summary = await billingService.getSalonSummary(req.user.tenantId);
      res.json(summary);
    })
  );

  return r;
}
