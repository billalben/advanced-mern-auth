import type { Request, Response } from "express";
import type { AuthService } from "./auth.services";
import type {
  ForgotPasswordInput,
  LoginInput,
  ResendVerificationInput,
  ResetPasswordInput,
  SignupInput,
  VerifyEmailInput,
} from "./auth.schemas";
import { ok, created, fail } from "../../shared/http/response";
import { getValidated } from "../../shared/middlewares/validate";
import {
  clearSessionCookies,
  readRefreshCookie,
  setSessionCookies,
} from "./auth.tokens";

export const createAuthController = (service: AuthService) => ({
  signup: async (req: Request, res: Response): Promise<void> => {
    const { body } = getValidated<{ body: SignupInput }>(req);
    const result = await service.signup(body);
    created(res, result, "User created successfully");
  },

  verifyEmail: async (req: Request, res: Response): Promise<void> => {
    const { body } = getValidated<{ body: VerifyEmailInput }>(req);
    const { user, tokens } = await service.verifyEmail(body.email, body.code);
    setSessionCookies(res, tokens);
    ok(res, user, "Email verified successfully");
  },

  login: async (req: Request, res: Response): Promise<void> => {
    const { body } = getValidated<{ body: LoginInput }>(req);
    const { user, tokens } = await service.login(body);
    setSessionCookies(res, tokens);
    ok(res, user, "Logged in successfully");
  },

  resendVerification: async (req: Request, res: Response): Promise<void> => {
    const { body } = getValidated<{ body: ResendVerificationInput }>(req);
    await service.resendVerification(body.email);
    ok(
      res,
      null,
      "If an account with that email is unverified, a new code has been sent",
    );
  },

  /**
   * Swaps the refresh cookie for new access + refresh cookies. Called by the
   * client's axios interceptor when a request fails with `UNAUTHENTICATED`.
   */
  refresh: async (req: Request, res: Response): Promise<void> => {
    try {
      const { user, tokens } = await service.refresh(readRefreshCookie(req));
      setSessionCookies(res, tokens);
      ok(res, user, "Session refreshed");
    } catch (error) {
      // A refresh token that no longer works is useless; drop both cookies.
      clearSessionCookies(res);
      throw error;
    }
  },

  /**
   * Clears this device's cookies. Refresh tokens are stateless, so a copy of
   * one stays valid until it expires; use logout-all to end every session.
   */
  logout: (_req: Request, res: Response): void => {
    clearSessionCookies(res);
    ok(res, null, "Logged out successfully");
  },

  logoutAll: async (req: Request, res: Response): Promise<void> => {
    if (!req.userId) {
      fail(res, 401, "Unauthorized");
      return;
    }
    await service.logoutAll(req.userId);
    clearSessionCookies(res);
    ok(res, null, "Logged out of all devices");
  },

  forgotPassword: async (req: Request, res: Response): Promise<void> => {
    const { body } = getValidated<{ body: ForgotPasswordInput }>(req);
    // Answers immediately with the same message for every email (see
    // `requestPasswordReset`), so this route can't reveal which emails exist.
    service.requestPasswordReset(body.email);
    ok(res, null, "If an account exists for that email, a reset link has been sent");
  },

  resetPassword: async (req: Request, res: Response): Promise<void> => {
    const { params, body } = getValidated<ResetPasswordInput>(req);
    await service.resetPassword(params.token, body.password);
    ok(res, null, "Password reset successful");
  },

  checkAuth: async (req: Request, res: Response): Promise<void> => {
    if (!req.userId) {
      fail(res, 401, "Unauthorized");
      return;
    }
    const { user } = await service.checkAuth(req.userId);
    ok(res, user);
  },
});

export type AuthController = ReturnType<typeof createAuthController>;
