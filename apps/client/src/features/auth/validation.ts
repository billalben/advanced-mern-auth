import type { ZodType } from "zod";
import { newPasswordSchema, signupBodySchema } from "@repo/shared";
import type { SignupInput } from "./auth.types";

// Same rules (limits, messages) the server validates with, from @repo/shared,
// so users get instant feedback. The server stays the source of truth.
export {
  EMAIL_MAX_LENGTH,
  NAME_MAX_LENGTH,
  PASSWORD_MAX_BYTES,
  PASSWORD_MIN_LENGTH,
} from "@repo/shared";

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

/** Runs a schema and returns the first message per top-level field. */
export const validateWith = <K extends string>(
  schema: ZodType,
  values: unknown,
): FieldErrors<K> => {
  const result = schema.safeParse(values);
  if (result.success) return {};

  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === "string") errors[field] ??= issue.message;
  }
  return errors as FieldErrors<K>;
};

export const validateSignup = (values: SignupInput) =>
  validateWith<keyof SignupInput>(signupBodySchema, values);

/** First problem with a new password, or `undefined` when it is acceptable. */
export const validateNewPassword = (password: string): string | undefined => {
  const result = newPasswordSchema.safeParse(password);
  return result.success ? undefined : result.error.issues[0]?.message;
};
