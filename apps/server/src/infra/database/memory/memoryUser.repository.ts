import { randomUUID } from "node:crypto";
import type { User } from "../../../modules/auth/user.entity";
import {
  EmailTakenError,
  type UserRepository,
} from "../../../modules/auth/user.repository";

/**
 * Map-backed `UserRepository`. Used by tests and as a minimal reference for
 * writing an adapter for another database. Data lives only in this process.
 *
 * Every method does its read-modify-write synchronously (no `await` in
 * between), which gives the same atomicity a real database must provide.
 */
export const createMemoryUserRepository = (): UserRepository => {
  const users = new Map<string, User>();

  const copy = (user: User | undefined): User | null =>
    user ? structuredClone(user) : null;

  const findWhere = (predicate: (user: User) => boolean): User | undefined => {
    for (const user of users.values()) {
      if (predicate(user)) return user;
    }
    return undefined;
  };

  const update = (id: string, patch: (user: User) => void): User | null => {
    const user = users.get(id);
    if (!user) return null;
    patch(user);
    return copy(user);
  };

  return {
    async findById(id) {
      return copy(users.get(id));
    },

    async findByEmail(email) {
      return copy(findWhere((user) => user.email === email));
    },

    async create(input) {
      if (findWhere((user) => user.email === input.email)) {
        throw new EmailTakenError(input.email);
      }
      const now = new Date();
      const user: User = {
        id: randomUUID(),
        email: input.email,
        name: input.name,
        passwordHash: input.passwordHash,
        isVerified: false,
        lastLogin: now,
        createdAt: now,
        tokenVersion: 0,
        verificationCodeHash: input.verificationCodeHash,
        verificationCodeExpiresAt: input.verificationCodeExpiresAt,
        verificationAttempts: 0,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      };
      users.set(user.id, user);
      return structuredClone(user);
    },

    async setVerificationCode(id, code) {
      update(id, (user) => {
        user.verificationCodeHash = code.hash;
        user.verificationCodeExpiresAt = code.expiresAt;
        user.verificationAttempts = 0;
      });
    },

    async registerVerificationAttempt(email, now) {
      const user = findWhere(
        (candidate) =>
          candidate.email === email &&
          !candidate.isVerified &&
          candidate.verificationCodeExpiresAt !== null &&
          candidate.verificationCodeExpiresAt > now,
      );
      if (!user) return null;
      user.verificationAttempts += 1;
      return copy(user);
    },

    async markVerified(id, now) {
      return update(id, (user) => {
        user.isVerified = true;
        user.verificationAttempts = 0;
        user.verificationCodeHash = null;
        user.verificationCodeExpiresAt = null;
        user.lastLogin = now;
      });
    },

    async recordLogin(id, now) {
      return update(id, (user) => {
        user.lastLogin = now;
      });
    },

    async setResetToken(id, token) {
      update(id, (user) => {
        user.resetTokenHash = token.hash;
        user.resetTokenExpiresAt = token.expiresAt;
      });
    },

    async findByValidResetToken(hash, now) {
      return copy(
        findWhere(
          (user) =>
            user.resetTokenHash === hash &&
            user.resetTokenExpiresAt !== null &&
            user.resetTokenExpiresAt > now,
        ),
      );
    },

    async completePasswordReset(id, tokenHash, passwordHash) {
      const user = users.get(id);
      if (!user || user.resetTokenHash !== tokenHash) return null;
      user.passwordHash = passwordHash;
      user.tokenVersion += 1;
      user.resetTokenHash = null;
      user.resetTokenExpiresAt = null;
      return copy(user);
    },
  };
};
