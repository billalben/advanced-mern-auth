import type {
  CodeSendPolicy,
  ExpiringHash,
  NewUser,
  User,
} from "./user.entity";

/** Thrown by `UserRepository.create` when the email is already registered. */
export class EmailTakenError extends Error {
  constructor(email: string) {
    super(`A user with email ${email} already exists`);
    this.name = "EmailTakenError";
  }
}

/**
 * Persistence port for users. Methods are named after use-case steps so any
 * atomicity they need (attempt counters, single-use tokens) lives in the
 * implementation, not in the service.
 *
 * To support another database, implement this interface and make it pass
 * `tests/integration/userRepository.contract.test.ts`.
 *
 * Emails are stored and matched lowercase; callers pass them normalized.
 * Methods taking an id return `null` (never throw) for unknown or malformed ids.
 */
export interface UserRepository {
  findById(id: string): Promise<User | null>;
  findByEmail(email: string): Promise<User | null>;

  /**
   * Creates an unverified user. Counts as the first code sent: the send
   * window starts at `input.verificationCodeSentAt`.
   * @throws EmailTakenError when the email is already registered.
   */
  create(input: NewUser): Promise<User>;

  /**
   * Atomically replaces the verification code of an unverified user and resets
   * its attempt counter — only if `policy` allows another code at `now`
   * (cooldown since the last code elapsed, and fewer than `maxPerWindow` codes
   * in the current window; a window older than `windowMs` starts over).
   * Returns `false`, changing nothing, when not allowed or the user is
   * unknown/verified. Concurrent calls must not exceed the policy.
   */
  issueVerificationCode(
    id: string,
    code: ExpiringHash,
    now: Date,
    policy: CodeSendPolicy,
  ): Promise<boolean>;

  /**
   * Atomically counts one verification attempt for an unverified user whose
   * code has not expired at `now`, and returns the updated user. Returns
   * `null` when there is no such user (unknown, verified, or code expired).
   */
  registerVerificationAttempt(email: string, now: Date): Promise<User | null>;

  /** Marks the user verified, clears the code, and records a login at `now`. */
  markVerified(id: string, now: Date): Promise<User | null>;

  recordLogin(id: string, now: Date): Promise<User | null>;

  /**
   * Replaces the password hash (e.g. upgrading an old algorithm) only if the
   * stored hash still equals `currentHash`, so a concurrent password change
   * is never overwritten. Returns whether it was replaced.
   */
  replacePasswordHash(
    id: string,
    currentHash: string,
    newHash: string,
  ): Promise<boolean>;

  /**
   * Deletes unverified users created before `createdBefore` (optionally only
   * the one with `email`). Verified users are never touched. Returns the count.
   */
  deleteStaleUnverified(createdBefore: Date, email?: string): Promise<number>;

  /** Bumps `tokenVersion`, invalidating every JWT issued to the user so far. */
  revokeSessions(id: string): Promise<User | null>;

  setResetToken(id: string, token: ExpiringHash): Promise<void>;

  /** Finds the user whose reset token hash matches and has not expired at `now`. */
  findByValidResetToken(hash: string, now: Date): Promise<User | null>;

  /**
   * Sets the new password, bumps `tokenVersion`, and clears the reset token —
   * only if the stored reset token hash still equals `tokenHash`, so a token
   * can be used once even under concurrent requests. Returns `null` otherwise.
   */
  completePasswordReset(
    id: string,
    tokenHash: string,
    passwordHash: string,
  ): Promise<User | null>;
}
