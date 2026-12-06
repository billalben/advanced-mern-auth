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
        lastLogin: null,
        createdAt: now,
        tokenVersion: 0,
        verificationCodeHash: input.verificationCodeHash,
        verificationCodeExpiresAt: input.verificationCodeExpiresAt,
        verificationAttempts: 0,
        verificationCodeSentAt: input.verificationCodeSentAt,
        verificationCodesSentInWindow: 1,
        verificationWindowStartedAt: input.verificationCodeSentAt,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
      };
      users.set(user.id, user);
      return structuredClone(user);
    },

    async issueVerificationCode(id, code, now, policy) {
      const user = users.get(id);
      if (!user || user.isVerified) return false;

      const t = now.getTime();
      const sentAt = user.verificationCodeSentAt?.getTime();
      if (sentAt !== undefined && sentAt > t - policy.cooldownMs) return false;

      const windowStartedAt = user.verificationWindowStartedAt?.getTime();
      const windowOpen =
        windowStartedAt !== undefined && windowStartedAt > t - policy.windowMs;
      if (windowOpen && user.verificationCodesSentInWindow >= policy.maxPerWindow) {
        return false;
      }

      user.verificationCodeHash = code.hash;
      user.verificationCodeExpiresAt = code.expiresAt;
      user.verificationAttempts = 0;
      user.verificationCodeSentAt = now;
      if (windowOpen) {
        user.verificationCodesSentInWindow += 1;
      } else {
        user.verificationCodesSentInWindow = 1;
        user.verificationWindowStartedAt = now;
      }
      return true;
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

    async deleteStaleUnverified(createdBefore, email) {
      let deleted = 0;
      for (const [id, user] of users) {
        if (
          !user.isVerified &&
          user.createdAt < createdBefore &&
          (email === undefined || user.email === email)
        ) {
          users.delete(id);
          deleted += 1;
        }
      }
      return deleted;
    },

    async replacePasswordHash(id, currentHash, newHash) {
      const user = users.get(id);
      if (!user || user.passwordHash !== currentHash) return false;
      user.passwordHash = newHash;
      return true;
    },

    async revokeSessions(id) {
      return update(id, (user) => {
        user.tokenVersion += 1;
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
