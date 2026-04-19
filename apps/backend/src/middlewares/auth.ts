import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import type { Env } from "../config/env.js";
import type { JwtPayload } from "@beauty-salon/types";
import { TenantStatus } from "@prisma/client";
import { AppError } from "../common/errors.js";
import { JWT_VERIFY_HS256 } from "../common/jwt-algorithms.js";
import { prisma } from "../lib/prisma.js";

export function createAuthMiddleware(env: Env) {
  function parseBearer(req: Request): string | null {
    const h = req.headers.authorization;
    if (!h?.startsWith("Bearer ")) return null;
    return h.slice(7);
  }

  async function requireAuth(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const token = parseBearer(req);
      if (!token) {
        throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      }
      const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, JWT_VERIFY_HS256) as JwtPayload;
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { tokenVersion: true },
      });
      if (!user || user.tokenVersion !== payload.tokenVersion) {
        throw new AppError(401, "Unauthorized", "UNAUTHORIZED");
      }

      const tenant = await prisma.tenant.findUnique({
        where: { id: payload.tenantId },
        select: { status: true },
      });
      if (!tenant || tenant.status === TenantStatus.SUSPENDED) {
        throw new AppError(403, "Salon suspended", "TENANT_SUSPENDED");
      }

      req.user = payload;
      next();
    } catch (e) {
      if (e instanceof AppError) {
        next(e);
        return;
      }
      next(new AppError(401, "Invalid or expired token", "UNAUTHORIZED"));
    }
  }

  return { requireAuth };
}
