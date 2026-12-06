import { Router, type RequestHandler } from "express";
import type { AuthController } from "./auth.controllers";
import { validateAll } from "../../shared/middlewares/validate";
import { authLimiters as limit } from "../../shared/middlewares/security/rateLimiter";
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

  router.post(
    "/signup",
    limit.signup,
    validateAll(signupSchema),
    ctrl.signup,
  );
  router.post(
    "/login",
    limit.login,
    limit.loginByEmail,
    validateAll(loginSchema),
    ctrl.login,
  );
  router.post("/refresh", limit.refresh, ctrl.refresh);
  router.post("/logout", ctrl.logout);
  router.post("/logout-all", requireAuth, ctrl.logoutAll);

  router.post(
    "/verify-email",
    limit.verifyEmail,
    validateAll(verifyEmailSchema),
    ctrl.verifyEmail,
  );

  router.post(
    "/resend-verification",
    limit.resendVerification,
    limit.resendVerificationByEmail,
    validateAll(resendVerificationSchema),
    ctrl.resendVerification,
  );

  router.post(
    "/forgot-password",
    limit.forgotPassword,
    limit.forgotPasswordByEmail,
    validateAll(forgotPasswordSchema),
    ctrl.forgotPassword,
  );

  router.post(
    "/reset-password/:token",
    limit.resetPassword,
    validateAll(resetPasswordSchema),
    ctrl.resetPassword,
  );

  return router;
};
