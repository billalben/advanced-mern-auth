import { createHmac } from "node:crypto";
import { env } from "../../config/env";

/**
 * Hash a bearer token (opaque reset token or low-entropy verification code)
 * before persisting it. HMAC keying prevents offline brute force of 6-digit
 * codes if the database is leaked without the application secret.
 */
export const hashToken = (token: string): string => {
  return createHmac("sha256", env.JWT_SECRET).update(token).digest("hex");
};
