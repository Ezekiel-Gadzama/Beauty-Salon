import { Router } from "express";
import type { AuthController } from "./auth.controller.js";
import { asyncHandler } from "../../common/async-handler.js";
import type { createAuthMiddleware } from "../../middlewares/auth.js";
import { authLimiter, authLoginLimiter } from "../../middlewares/rate-limit.js";

type AuthMw = ReturnType<typeof createAuthMiddleware>;

export function createAuthRouter(
  ctrl: AuthController,
  authMw: AuthMw
): Router {
  const r = Router();

  r.post(
    "/register",
    authLimiter,
    asyncHandler((req, res) => ctrl.registerSalon(req, res))
  );
  r.post(
    "/register/customer",
    authLimiter,
    asyncHandler((req, res) => ctrl.registerCustomer(req, res))
  );
  r.post("/login", authLoginLimiter, asyncHandler((req, res) => ctrl.login(req, res)));
  r.post("/refresh", authLimiter, asyncHandler((req, res) => ctrl.refresh(req, res)));
  r.post(
    "/logout",
    authMw.requireAuth,
    asyncHandler((req, res) => ctrl.logout(req, res))
  );

  return r;
}
