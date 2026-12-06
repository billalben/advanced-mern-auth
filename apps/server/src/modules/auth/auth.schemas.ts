import { z } from "zod";

// Explicit upper bounds on every input: clear 400s instead of spending
// bcrypt/DB work on oversized values. The JSON parser also caps bodies at 10kb.
export const NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254; // RFC 5321 path limit
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72; // bcrypt ignores anything past 72 bytes
// Reset tokens are 32 random bytes, base64url-encoded (see auth.services.ts).
const RESET_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const maxBytes = (value: string): boolean =>
  Buffer.byteLength(value, "utf8") <= PASSWORD_MAX_BYTES;

const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .refine(maxBytes, {
    message: `Password must be at most ${PASSWORD_MAX_BYTES} bytes`,
  })
  .regex(/[A-Za-z]/, "Password must contain a letter")
  .regex(/[0-9]/, "Password must contain a number")
  .regex(/[^A-Za-z0-9]/, "Password must contain a special character");

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(EMAIL_MAX_LENGTH, `Email must be at most ${EMAIL_MAX_LENGTH} characters`)
  .pipe(z.email("Invalid email address"));

const nameSchema = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(NAME_MAX_LENGTH, `Name must be at most ${NAME_MAX_LENGTH} characters`)
  // Control characters (newlines, NUL...) have no place in a display name and
  // can break email headers/templates or log lines.
  .regex(/^[^\p{Cc}]*$/u, "Name contains invalid characters");

export const signupSchema = z.object({
  body: z.object({
    name: nameSchema,
    email: emailSchema,
    password: passwordSchema,
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: emailSchema,
    // No strength rules on login (older accounts), only the size cap.
    password: z
      .string()
      .min(1, "Password is required")
      .refine(maxBytes, { message: "Invalid credentials" }),
  }),
});

export const verifyEmailSchema = z.object({
  body: z.object({
    email: emailSchema,
    code: z.string().regex(/^\d{6}$/, "Verification code must be 6 digits"),
  }),
});

export const resendVerificationSchema = z.object({
  body: z.object({
    email: emailSchema,
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: emailSchema,
  }),
});

export const resetPasswordSchema = z.object({
  params: z.object({
    token: z
      .string()
      .regex(RESET_TOKEN_PATTERN, "Invalid or expired reset token"),
  }),
  body: z.object({
    password: passwordSchema,
  }),
});

export type SignupInput = z.infer<typeof signupSchema>["body"];
export type LoginInput = z.infer<typeof loginSchema>["body"];
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>["body"];
export type ResendVerificationInput = z.infer<
  typeof resendVerificationSchema
>["body"];
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>["body"];
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
