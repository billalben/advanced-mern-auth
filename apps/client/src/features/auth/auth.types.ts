import type { PublicUserOf } from "@repo/shared";

// Request shapes come from @repo/shared, the same types the server validates.
export type {
  ForgotPasswordInput,
  LoginInput,
  SignupInput,
  VerifyEmailInput,
} from "@repo/shared";

/** The user as received over JSON (dates are ISO strings). */
export type User = PublicUserOf<string>;

export interface ResetPasswordInput {
  token: string;
  password: string;
}
