import type { JwtPayload } from "@beauty-salon/types";

export type TenantContext = { tenantId: string; slug: string };

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload;
      inferredCountryCode?: string;
      tenantContext?: TenantContext;
      platformOperator?: { id: string; email: string };
    }
  }
}

export {};
