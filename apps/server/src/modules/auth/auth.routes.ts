import { Router, type RequestHandler } from "express";
import type { AuthController } from "./auth.controllers";
import { validateAll } from "../../shared/middlewares/validate";
import { authLimiter } from "../../shared/middlewares/security/rateLimiter";
import {
  forgotPasswordSchema,
  loginSchema,
  resendVerificationSchema,
  resetPasswordSchema,
  signupSchema,
  verifyEmailSchema,
} from "./auth.schemas";

export interface AuthRouterDeps {
  controller: AuthController;
  requireAuth: RequestHandler;
}

export const createAuthRouter = ({
  controller: ctrl,
  requireAuth,
}: AuthRouterDeps): Router => {
  const router = Router();

  router.get("/check-auth", requireAuth, ctrl.checkAuth);

  router.post("/signup", validateAll(signupSchema), ctrl.signup);
  router.post("/login", authLimiter, validateAll(loginSchema), ctrl.login);
  router.post("/logout", ctrl.logout);

  router.post(
    "/verify-email",
    authLimiter,
    validateAll(verifyEmailSchema),
    ctrl.verifyEmail,
  );

  router.post(
    "/resend-verification",
    authLimiter,
    validateAll(resendVerificationSchema),
    ctrl.resendVerification,
  );

  router.post(
    "/forgot-password",
    authLimiter,
    validateAll(forgotPasswordSchema),
    ctrl.forgotPassword,
  );

  router.post(
    "/reset-password/:token",
    validateAll(resetPasswordSchema),
    ctrl.resetPassword,
  );

  return router;
};
