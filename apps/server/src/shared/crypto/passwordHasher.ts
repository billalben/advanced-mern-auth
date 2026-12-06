import { hash as argon2Hash, verify as argon2Verify } from "@node-rs/argon2";
import bcrypt from "bcryptjs";

/**
 * Hashes and checks passwords. Injected into the auth service so the algorithm
 * can change without touching business logic (and tests can use cheap params).
 */
export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /** `false` for a wrong password or an unreadable hash — never throws. */
  verify(passwordHash: string, password: string): Promise<boolean>;
  /** `true` when the hash uses an older algorithm or weaker parameters. */
  needsRehash(passwordHash: string): boolean;
}

export interface Argon2Params {
  /** Memory in KiB. */
  memoryCost: number;
  /** Iterations. */
  timeCost: number;
  parallelism: number;
}

/** OWASP minimum recommendation for argon2id (19 MiB, 2 iterations, 1 lane). */
export const DEFAULT_ARGON2_PARAMS: Argon2Params = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
};

const isBcryptHash = (hash: string): boolean => /^\$2[aby]\$/.test(hash);

/**
 * argon2id via a native, async binding (doesn't block the event loop, unlike
 * pure-JS bcrypt). Hashes created by the old bcrypt implementation still
 * verify, and report `needsRehash` so they are upgraded on the next login.
 */
export const createArgon2PasswordHasher = (
  params: Argon2Params = DEFAULT_ARGON2_PARAMS,
): PasswordHasher => {
  // Hashes with exactly these parameters are current; anything else is upgraded.
  const currentPrefix = `$argon2id$v=19$m=${params.memoryCost},t=${params.timeCost},p=${params.parallelism}$`;

  return {
    hash: (password) => argon2Hash(password, params),

    async verify(passwordHash, password) {
      try {
        if (isBcryptHash(passwordHash)) {
          return await bcrypt.compare(password, passwordHash);
        }
        return await argon2Verify(passwordHash, password);
      } catch {
        return false;
      }
    },

    needsRehash: (passwordHash) => !passwordHash.startsWith(currentPrefix),
  };
};
