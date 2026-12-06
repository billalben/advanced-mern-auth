// Bound into every JWT and checked on verify. Change them per project.
export const JWT_ISSUER = "auth-server";
export const JWT_AUDIENCE = "auth-client";
const MINUTE = 60_000;
const DAY = 86_400_000;
/** Lifetime of the access JWT and its cookie. */
export const ACCESS_TOKEN_TTL_MS = 15 * MINUTE;
/**
 * Lifetime of each refresh JWT. Every refresh issues a new one, so a session
 * ends after this long without activity (sliding).
 */
export const REFRESH_TOKEN_TTL_MS = 7 * DAY;
/** A session ends this long after login, however often it is refreshed. */
export const SESSION_MAX_AGE_MS = 30 * DAY;
export const VERIFICATION_TOKEN_TTL_MS = 3_600_000; // 1 hour
export const RESET_TOKEN_TTL_MS = 1_800_000; // 30 minutes
export const MAX_VERIFICATION_ATTEMPTS = 5;
/** Unverified accounts older than this are deleted and their email freed. */
export const UNVERIFIED_ACCOUNT_TTL_MS = 7 * 86_400_000; // 7 days
/** At most 5 codes per hour (signup included), at least 1 minute apart. */
export const VERIFICATION_CODE_SEND_POLICY = {
  cooldownMs: 60_000,
  windowMs: 3_600_000,
  maxPerWindow: 5,
} as const;
