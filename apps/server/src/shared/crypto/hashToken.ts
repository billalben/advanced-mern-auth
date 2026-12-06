import { createHmac, hkdfSync } from "node:crypto";
import { env } from "../../config/env";

/**
 * Key for hashing stored tokens, separate from the JWT signing key so one can
 * be rotated without the other. `TOKEN_HASH_SECRET` when set; otherwise
 * derived from `JWT_SECRET` with HKDF (rotating `JWT_SECRET` then also
 * invalidates pending verification codes and reset links).
 */
const TOKEN_HASH_KEY: Buffer = env.TOKEN_HASH_SECRET
  ? Buffer.from(env.TOKEN_HASH_SECRET, "utf8")
  : Buffer.from(hkdfSync("sha256", env.JWT_SECRET, "", "auth:token-hash", 32));

/**
 * Hash a bearer token (opaque reset token or low-entropy verification code)
 * before persisting it. HMAC keying prevents offline brute force of 6-digit
 * codes if the database is leaked without the application secret.
 */
export const hashToken = (token: string): string => {
  return createHmac("sha256", TOKEN_HASH_KEY).update(token).digest("hex");
};
