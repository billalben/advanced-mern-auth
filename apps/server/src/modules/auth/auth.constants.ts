export const AUTH_TOKEN_EXPIRATION = "1d";
// Bound into every JWT and checked on verify. Change them per project.
export const JWT_ISSUER = "auth-server";
export const JWT_AUDIENCE = "auth-client";
export const AUTH_COOKIE_MAX_AGE_MS = 86_400_000; // 1 day
export const VERIFICATION_TOKEN_TTL_MS = 3_600_000; // 1 hour
export const RESET_TOKEN_TTL_MS = 1_800_000; // 30 minutes
export const BCRYPT_ROUNDS = 12;
export const MAX_VERIFICATION_ATTEMPTS = 5;
/** Unverified accounts older than this are deleted and their email freed. */
export const UNVERIFIED_ACCOUNT_TTL_MS = 7 * 86_400_000; // 7 days
/** At most 5 codes per hour (signup included), at least 1 minute apart. */
export const VERIFICATION_CODE_SEND_POLICY = {
  cooldownMs: 60_000,
  windowMs: 3_600_000,
  maxPerWindow: 5,
} as const;
