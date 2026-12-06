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
  lastLogin: Date;
  createdAt: Date;
  /** Bumped to revoke every JWT issued before (e.g. on password reset). */
  tokenVersion: number;
  verificationCodeHash: string | null;
  verificationCodeExpiresAt: Date | null;
  verificationAttempts: number;
  resetTokenHash: string | null;
  resetTokenExpiresAt: Date | null;
}

export interface NewUser {
  email: string;
  name: string;
  passwordHash: string;
  verificationCodeHash: string;
  verificationCodeExpiresAt: Date;
}

export interface ExpiringHash {
  hash: string;
  expiresAt: Date;
}
