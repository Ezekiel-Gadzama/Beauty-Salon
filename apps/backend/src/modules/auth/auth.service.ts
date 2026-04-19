import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { UserRole } from "@beauty-salon/types";
import type { JwtPayload } from "@beauty-salon/types";
import {
  UserRole as PrismaRole,
  SubscriptionPlan,
  SubscriptionBillingStatus,
} from "@prisma/client";
import type { Env } from "../../config/env.js";
import {
  JWT_VERIFY_HS256,
  signOptionsAccess,
  signOptionsRefresh,
} from "../../common/jwt-algorithms.js";
import { prisma } from "../../lib/prisma.js";
import { AppError } from "../../common/errors.js";
function toPayload(
  user: {
    id: string;
    email: string;
    role: PrismaRole;
    tenantId: string;
    tokenVersion: number;
  }
): JwtPayload {
  return {
    sub: user.id,
    email: user.email,
    role: user.role as UserRole,
    tenantId: user.tenantId,
    tokenVersion: user.tokenVersion,
  };
}

export class AuthService {
  constructor(private readonly env: Env) {}

  private signAccess(payload: JwtPayload): string {
    return jwt.sign(
      { ...payload },
      this.env.JWT_ACCESS_SECRET,
      signOptionsAccess(this.env.JWT_ACCESS_EXPIRES)
    );
  }

  private signRefresh(userId: string): string {
    return jwt.sign(
      { sub: userId, typ: "refresh" },
      this.env.JWT_REFRESH_SECRET,
      signOptionsRefresh(this.env.JWT_REFRESH_EXPIRES)
    );
  }

  async registerSalon(input: {
    tenantName: string;
    slug: string;
    email: string;
    password: string;
  }) {
    const existing = await prisma.tenant.findUnique({ where: { slug: input.slug } });
    if (existing) {
      throw new AppError(409, "Slug already taken", "SLUG_TAKEN");
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    const result = await prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: input.tenantName,
          slug: input.slug,
          subscriptionPlan: SubscriptionPlan.BASIC,
        },
      });

      await tx.subscription.create({
        data: {
          tenantId: tenant.id,
          plan: SubscriptionPlan.BASIC,
          status: SubscriptionBillingStatus.ACTIVE,
        },
      });

      const user = await tx.user.create({
        data: {
          email: input.email.toLowerCase(),
          passwordHash,
          role: PrismaRole.ADMIN,
          tenantId: tenant.id,
        },
      });

      return { tenant, user };
    });

    const payload = toPayload(result.user);
    const accessToken = this.signAccess(payload);
    const refreshToken = this.signRefresh(result.user.id);
    const refreshHash = await bcrypt.hash(refreshToken, 12);
    await prisma.user.update({
      where: { id: result.user.id },
      data: { refreshTokenHash: refreshHash },
    });

    return {
      accessToken,
      refreshToken,
      tenant: { id: result.tenant.id, name: result.tenant.name, slug: result.tenant.slug },
      user: { id: result.user.id, email: result.user.email, role: result.user.role },
    };
  }

  async registerCustomer(input: {
    tenantSlug: string;
    email: string;
    password: string;
    phone?: string;
  }) {
    const tenant = await prisma.tenant.findUnique({ where: { slug: input.tenantSlug } });
    if (!tenant) {
      throw new AppError(404, "Salon not found", "TENANT_NOT_FOUND");
    }

    const existing = await prisma.user.findUnique({
      where: {
        tenantId_email: { tenantId: tenant.id, email: input.email.toLowerCase() },
      },
    });
    if (existing) {
      throw new AppError(409, "Email already registered", "EMAIL_TAKEN");
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    const user = await prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        passwordHash,
        role: PrismaRole.CUSTOMER,
        tenantId: tenant.id,
        customer: {
          create: {
            tenantId: tenant.id,
            phone: input.phone,
          },
        },
      },
      include: { customer: true },
    });

    const payload = toPayload(user);
    const accessToken = this.signAccess(payload);
    const refreshToken = this.signRefresh(user.id);
    const refreshHash = await bcrypt.hash(refreshToken, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: refreshHash },
    });

    return {
      accessToken,
      refreshToken,
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      user: { id: user.id, email: user.email, role: user.role },
    };
  }

  async login(input: { email: string; password: string; tenantSlug?: string }) {
    let tenantId: string | undefined;

    if (input.tenantSlug) {
      const t = await prisma.tenant.findUnique({ where: { slug: input.tenantSlug } });
      if (!t) throw new AppError(404, "Salon not found", "TENANT_NOT_FOUND");
      tenantId = t.id;
    }

    const user = await prisma.user.findFirst({
      where: {
        email: input.email.toLowerCase(),
        ...(tenantId ? { tenantId } : {}),
      },
    });

    if (!user) {
      throw new AppError(401, "Invalid credentials", "BAD_CREDENTIALS");
    }

    const ok = await bcrypt.compare(input.password, user.passwordHash);
    if (!ok) {
      throw new AppError(401, "Invalid credentials", "BAD_CREDENTIALS");
    }

    const payload = toPayload(user);
    const accessToken = this.signAccess(payload);
    const refreshToken = this.signRefresh(user.id);
    const refreshHash = await bcrypt.hash(refreshToken, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: refreshHash },
    });

    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: user.tenantId } });

    return {
      accessToken,
      refreshToken,
      tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug },
      user: { id: user.id, email: user.email, role: user.role },
    };
  }

  async refresh(refreshToken: string) {
    let decoded: jwt.JwtPayload;
    try {
      decoded = jwt.verify(
        refreshToken,
        this.env.JWT_REFRESH_SECRET,
        JWT_VERIFY_HS256
      ) as jwt.JwtPayload;
    } catch {
      throw new AppError(401, "Invalid refresh token", "BAD_REFRESH");
    }
    const typ = (decoded as { typ?: string }).typ;
    if (typ !== "refresh" || !decoded.sub) {
      throw new AppError(401, "Invalid refresh token", "BAD_REFRESH");
    }

    const user = await prisma.user.findUnique({ where: { id: decoded.sub } });
    if (!user?.refreshTokenHash) {
      throw new AppError(401, "Session expired", "SESSION_EXPIRED");
    }

    const matches = await bcrypt.compare(refreshToken, user.refreshTokenHash);
    if (!matches) {
      throw new AppError(401, "Session expired", "SESSION_EXPIRED");
    }

    const payload = toPayload(user);
    const accessToken = this.signAccess(payload);
    const newRefresh = this.signRefresh(user.id);
    const refreshHash = await bcrypt.hash(newRefresh, 12);
    await prisma.user.update({
      where: { id: user.id },
      data: { refreshTokenHash: refreshHash },
    });

    return { accessToken, refreshToken: newRefresh };
  }

  async logout(userId: string) {
    await prisma.user.update({
      where: { id: userId },
      data: {
        refreshTokenHash: null,
        tokenVersion: { increment: 1 },
      },
    });
  }
}
