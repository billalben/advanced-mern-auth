import { z } from "zod";

// One definition of every auth input rule, used by the server to validate
// requests and by the client for instant form feedback. The server stays the
// source of truth: it re-validates everything.

export const NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254; // RFC 5321 path limit
export const PASSWORD_MIN_LENGTH = 8;
// Caps hashing work on oversized input (argon2 itself has no small limit).
export const PASSWORD_MAX_BYTES = 128;
/** Reset tokens are 32 random bytes, base64url-encoded. */
export const RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
export const VERIFICATION_CODE_PATTERN = /^\d{6}$/;

/** UTF-8 size; works in Node and browsers alike. */
const utf8Length = (value: string): number =>
  new TextEncoder().encode(value).length;

const withinMaxBytes = (value: string): boolean =>
  utf8Length(value) <= PASSWORD_MAX_BYTES;

/** Strength rules for a new password (signup, reset). */
export const newPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .refine(withinMaxBytes, {
    message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
  })
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number")
  .regex(/[^A-Za-z0-9]/, "Password must contain a special character");

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(EMAIL_MAX_LENGTH, `Email must be at most ${EMAIL_MAX_LENGTH} characters`)
  .pipe(z.email("Invalid email address"));

export const nameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(NAME_MAX_LENGTH, `Name must be at most ${NAME_MAX_LENGTH} characters`)
  // Control characters (newlines, NUL...) have no place in a display name and
  // can break email headers/templates or log lines.
  .regex(/^[^\p{Cc}]*$/u, "Name contains invalid characters");

/** The part of an email before `@`, when long enough to be meaningful in a password. */
const emailLocalPart = (email: string): string | undefined => {
  const local = email.split("@")[0] ?? "";
  return local.length >= 3 ? local.toLowerCase() : undefined;
};

export const signupBodySchema = z
  .object({
    name: nameSchema,
    email: emailSchema,
    password: newPasswordSchema,
  })
  .superRefine(({ email, password }, ctx) => {
    const local = emailLocalPart(email);
    if (local && password.toLowerCase().includes(local)) {
      ctx.addIssue({
        code: "custom",
        path: ["password"],
        message: "Password must not contain your email",
      });
    }
  });

export const loginBodySchema = z.object({
  email: emailSchema,
  // No strength rules on login (older accounts), only the size cap.
  password: z
    .string()
    .min(1, "Password is required")
    .refine(withinMaxBytes, { message: "Invalid credentials" }),
});

export const verifyEmailBodySchema = z.object({
  email: emailSchema,
  code: z.string().regex(VERIFICATION_CODE_PATTERN, "Verification code must be 6 digits"),
});

/** Body of routes that take only an email (resend verification, forgot password). */
export const emailBodySchema = z.object({
  email: emailSchema,
});

export const resetPasswordParamsSchema = z.object({
  token: z.string().regex(RESET_TOKEN_PATTERN, "Invalid or expired reset token"),
});

export const resetPasswordBodySchema = z.object({
  password: newPasswordSchema,
});

export type SignupInput = z.infer<typeof signupBodySchema>;
export type LoginInput = z.infer<typeof loginBodySchema>;
export type VerifyEmailInput = z.infer<typeof verifyEmailBodySchema>;
export type EmailInput = z.infer<typeof emailBodySchema>;
export type ResendVerificationInput = EmailInput;
export type ForgotPasswordInput = EmailInput;

/**
 * The user as the API exposes it. The server works with `Date`s
 * (`PublicUserOf<Date>`); over JSON the client receives ISO strings
 * (`PublicUserOf<string>`).
 */
export interface PublicUserOf<TDate> {
  id: string;
  email: string;
  name: string;
  isVerified: boolean;
  createdAt: TDate;
  /** null until the first login. */
  lastLogin: TDate | null;
}
