import { z } from "zod";
import {
  emailBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  resetPasswordParamsSchema,
  signupBodySchema,
  verifyEmailBodySchema,
} from "@repo/shared";

// The field rules (limits, messages) live in `@repo/shared` so the client
// validates exactly the same way. These schemas only say where in the request
// each part is (`validateAll` checks body + params + query together).

export {
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
} from "@repo/shared";

export type {
  ForgotPasswordInput,
  LoginInput,
  ResendVerificationInput,
  SignupInput,
  VerifyEmailInput,
} from "@repo/shared";

export const signupSchema = z.object({ body: signupBodySchema });

export const loginSchema = z.object({ body: loginBodySchema });

export const verifyEmailSchema = z.object({ body: verifyEmailBodySchema });

export const resendVerificationSchema = z.object({ body: emailBodySchema });

export const forgotPasswordSchema = z.object({ body: emailBodySchema });

export const resetPasswordSchema = z.object({
  params: resetPasswordParamsSchema,
  body: resetPasswordBodySchema,
});

export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
