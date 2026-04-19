import type { RequestHandler } from "express";
import { TenantStatus } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { AppError } from "../common/errors.js";

/**
 * Resolves tenant from `req.params.salonSlug` or `X-Tenant-Slug` header.
 * Attaches `req.tenantContext`. Returns 404 if missing or suspended.
 */
export function resolveTenantMiddleware(): RequestHandler {
  return async (req, _res, next) => {
    try {
      const fromParam = (req.params as { salonSlug?: string }).salonSlug;
      const fromHeader = req.get("x-tenant-slug");
      const raw = (fromParam ?? fromHeader ?? "").trim();
      if (!raw) {
        next(new AppError(400, "Salon slug required", "VALIDATION"));
        return;
      }

      const tenant = await prisma.tenant.findFirst({
        where: {
          OR: [{ slug: raw }, { slug: raw.toLowerCase() }],
        },
        select: { id: true, slug: true, status: true },
      });

      if (!tenant || tenant.status === TenantStatus.SUSPENDED) {
        next(new AppError(404, "Salon not found", "NOT_FOUND"));
        return;
      }

      req.tenantContext = { tenantId: tenant.id, slug: tenant.slug };
      next();
    } catch (e) {
      next(e);
    }
  };
}
