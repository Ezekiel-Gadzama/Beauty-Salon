import { z } from "zod";

export const registerSalonSchema = z.object({
  tenantName: z.string().min(2).max(120),
  slug: z
    .string()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

export const registerCustomerSchema = z.object({
  tenantSlug: z.string().min(1),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  phone: z.string().max(32).optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  tenantSlug: z.string().optional(),
});

export const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});
