/**
 * The user as the auth module sees it. Database-neutral: every repository
 * implementation maps its own storage format to and from this shape.
 */
export interface User {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  isVerified: boolean;
  /** `null` until the first login (verifying the email counts as one). */
  lastLogin: Date | null;
  createdAt: Date;
  /** Bumped to revoke every JWT issued before (e.g. on password reset). */
  tokenVersion: number;
  verificationCodeHash: string | null;
  verificationCodeExpiresAt: Date | null;
  /** Wrong guesses against the current code; reset when a new code is issued. */
  verificationAttempts: number;
  /** When the current code was sent (drives the resend cooldown). */
  verificationCodeSentAt: Date | null;
  /** Codes sent since `verificationWindowStartedAt` (caps resends per window). */
  verificationCodesSentInWindow: number;
  verificationWindowStartedAt: Date | null;
  resetTokenHash: string | null;
  resetTokenExpiresAt: Date | null;
}

export interface NewUser {
  email: string;
  name: string;
  passwordHash: string;
  verificationCodeHash: string;
  verificationCodeExpiresAt: Date;
  /** When the signup code is sent; starts the resend cooldown and window. */
  verificationCodeSentAt: Date;
}

export interface ExpiringHash {
  hash: string;
  expiresAt: Date;
}

/** Limits on how often a new verification code may be issued to one user. */
export interface CodeSendPolicy {
  /** Minimum time between two codes. */
  cooldownMs: number;
  /** Length of the window `maxPerWindow` applies to. */
  windowMs: number;
  /** Codes allowed per window, the signup code included. */
  maxPerWindow: number;
}
