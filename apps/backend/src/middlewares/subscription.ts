import type { Request, Response, NextFunction } from "express";
import type { SubscriptionPlan } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../common/errors.js";

const rank: Record<SubscriptionPlan, number> = {
  BASIC: 0,
  PRO: 1,
  ENTERPRISE: 2,
};

export function requirePlan(...minimum: SubscriptionPlan[]) {
  const need = Math.max(...minimum.map((p) => rank[p]));
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    if (!req.user) {
      next(new AppError(401, "Unauthorized", "UNAUTHORIZED"));
      return;
    }
    try {
      const tenant = await prisma.tenant.findUnique({
        where: { id: req.user.tenantId },
        select: { subscriptionPlan: true },
      });
      if (!tenant) {
        next(new AppError(404, "Tenant not found", "TENANT_NOT_FOUND"));
        return;
      }
      if (rank[tenant.subscriptionPlan] < need) {
        next(
          new AppError(402, "Plan upgrade required", "PLAN_REQUIRED", {
            current: tenant.subscriptionPlan,
          })
        );
        return;
      }
      next();
    } catch (e) {
      next(e);
    }
  };
}
