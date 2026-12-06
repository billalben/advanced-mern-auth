import type { Request, Response } from "express";
import * as service from "./auth.services";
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
import { clearAuthCookie, setAuthCookie } from "./auth.tokens";

export const signup = async (req: Request, res: Response): Promise<void> => {
  const { body } = getValidated<{ body: SignupInput }>(req);
  const result = await service.signup(body);
  created(res, result, "User created successfully");
};

export const verifyEmail = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = getValidated<{ body: VerifyEmailInput }>(req);
  const { user, token } = await service.verifyEmail(
    body.email,
    body.code,
  );
  setAuthCookie(res, token);
  ok(res, user, "Email verified successfully");
};

export const login = async (req: Request, res: Response): Promise<void> => {
  const { body } = getValidated<{ body: LoginInput }>(req);
  const { user, token } = await service.login(body);
  setAuthCookie(res, token);
  ok(res, user, "Logged in successfully");
};

export const resendVerification = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = getValidated<{ body: ResendVerificationInput }>(req);
  await service.resendVerification(body.email);
  ok(
    res,
    null,
    "If an account with that email is unverified, a new code has been sent",
  );
};

export const logout = (_req: Request, res: Response): void => {
  clearAuthCookie(res);
  ok(res, null, "Logged out successfully");
};

export const forgotPassword = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { body } = getValidated<{ body: ForgotPasswordInput }>(req);
  await service.forgotPassword(body.email);
  ok(res, null, "Password reset link sent to your email");
};

export const resetPassword = async (
  req: Request,
  res: Response,
): Promise<void> => {
  const { params, body } = getValidated<ResetPasswordInput>(req);
  await service.resetPassword(params.token, body.password);
  ok(res, null, "Password reset successful");
};

export const checkAuth = async (req: Request, res: Response): Promise<void> => {
  if (!req.userId) {
    fail(res, 401, "Unauthorized");
    return;
  }
  const { user } = await service.checkAuth(req.userId);
  ok(res, user);
};
