import { createHash } from "node:crypto";
import { logger } from "../../config/logger";

/** Tells whether a password is known from public data breaches. */
export interface BreachedPasswordChecker {
  /** Resolves `false` when unknown *or* when the check could not run (fail-open). */
  isBreached(password: string): Promise<boolean>;
}

/** Disables the check (tests, offline development). */
export const noBreachCheck: BreachedPasswordChecker = {
  isBreached: async () => false,
};

export interface HibpCheckerOptions {
  timeoutMs?: number;
  /** Injectable for tests. */
  fetchFn?: typeof fetch;
}

const RANGE_API = "https://api.pwnedpasswords.com/range/";

/**
 * Have I Been Pwned "range" API with k-anonymity: only the first 5 hex chars
 * of the password's SHA-1 leave the server, and `Add-Padding` hides the real
 * response size. Any failure or timeout counts as "not breached" so an outage
 * of the API never blocks signups.
 */
export const createHibpChecker = ({
  timeoutMs = 2_000,
  fetchFn = fetch,
}: HibpCheckerOptions = {}): BreachedPasswordChecker => ({
  async isBreached(password) {
    const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);

    try {
      const response = await fetchFn(`${RANGE_API}${prefix}`, {
        headers: { "Add-Padding": "true", "User-Agent": "auth-server" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        logger.warn({ status: response.status }, "Breached-password check failed; skipping");
        return false;
      }

      const body = await response.text();
      return body.split("\n").some((line) => {
        const [hashSuffix, count] = line.trim().split(":");
        // Padding entries have a count of 0.
        return hashSuffix === suffix && Number(count) > 0;
      });
    } catch (error) {
      logger.warn({ err: error }, "Breached-password check unavailable; skipping");
      return false;
    }
  },
});
