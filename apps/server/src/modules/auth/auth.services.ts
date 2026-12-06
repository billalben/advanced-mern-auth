import { randomBytes, timingSafeEqual } from "node:crypto";
import { logger } from "../../config/logger";
import { AppError } from "../../shared/errors/AppError";
import { fireAndForget } from "../../shared/async/fireAndForget";
import { hashToken } from "../../shared/crypto/hashToken";
import type { PasswordHasher } from "../../shared/crypto/passwordHasher";
import type { BreachedPasswordChecker } from "../../shared/crypto/breachedPasswords";
import type { LoginInput, SignupInput } from "./auth.schemas";
import type { AuthResult, PublicUser } from "./auth.types";
import {
  MAX_VERIFICATION_ATTEMPTS,
  RESET_TOKEN_TTL_MS,
  UNVERIFIED_ACCOUNT_TTL_MS,
  VERIFICATION_CODE_SEND_POLICY,
} from "./auth.constants";
import {
  createVerificationCode,
  signAuthToken,
  signRefreshToken,
  verifyRefreshToken,
  type SessionTokens,
} from "./auth.tokens";
import { toPublicUser } from "./auth.mappers";
import type { AuthMailer } from "./auth.mailer";
import type { User } from "./user.entity";
import { EmailTakenError, type UserRepository } from "./user.repository";

export interface AuthServiceDeps {
  users: UserRepository;
  mailer: AuthMailer;
  /** Base URL of the client app, used to build password reset links. */
  clientUrl: string;
  passwordHasher: PasswordHasher;
  /** Rejects new passwords found in public breaches (`noBreachCheck` to disable). */
  breachChecker: BreachedPasswordChecker;
  /** Current time; injectable so tests can move past cooldowns/expiry. */
  now?: () => Date;
}

const hashesMatch = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

const emailTaken = (): AppError =>
  AppError.conflict("User already exists", "EMAIL_TAKEN");

const invalidRefreshToken = (): AppError =>
  AppError.unauthorized("Session expired. Please log in again", "INVALID_REFRESH_TOKEN");

export const createAuthService = ({
  users,
  mailer,
  clientUrl,
  passwordHasher,
  breachChecker,
  now = () => new Date(),
}: AuthServiceDeps) => {
  // Compared against when the email is unknown, so a missing account takes as
  // long to reject as a wrong password (prevents account discovery by timing).
  let dummyPasswordHash: Promise<string> | undefined;
  const getDummyPasswordHash = (): Promise<string> =>
    (dummyPasswordHash ??= passwordHasher.hash(randomBytes(16).toString("hex")));

  /**
   * Access + refresh tokens for `user`. `sessionStartedAt` is the login time;
   * refreshes carry it over so a session can't outlive `SESSION_MAX_AGE_MS`.
   */
  const issueTokens = (user: User, sessionStartedAt: Date): SessionTokens => {
    const refresh = signRefreshToken(user.id, user.tokenVersion, sessionStartedAt, now());
    return {
      accessToken: signAuthToken(user.id, user.tokenVersion),
      refreshToken: refresh.token,
      refreshTokenMaxAgeMs: refresh.maxAgeMs,
    };
  };

  /** Hashes a new password after rejecting ones known from data breaches. */
  const hashNewPassword = async (password: string): Promise<string> => {
    if (await breachChecker.isBreached(password)) {
      throw AppError.validation([
        {
          path: "body.password",
          message:
            "This password has appeared in a data breach. Please choose a different one",
        },
      ]);
    }
    return passwordHasher.hash(password);
  };

  const unverifiedCutoff = (): Date =>
    new Date(now().getTime() - UNVERIFIED_ACCOUNT_TTL_MS);

  /**
   * Sends an email in the background; failures are logged, never thrown.
   * Log context carries the user id only — no email addresses (PII) in logs.
   */
  const sendInBackground = (
    send: Promise<void>,
    context: Record<string, unknown>,
    message: string,
  ): void => {
    fireAndForget(send, (error) => {
      logger.error({ err: error, ...context }, message);
    });
  };

  const signup = async (
    input: SignupInput,
  ): Promise<{ name: string; email: string }> => {
    const { name, email, password } = input;

    const existing = await users.findByEmail(email);
    if (existing) {
      // An abandoned, never-verified signup doesn't hold the email forever.
      const stale =
        !existing.isVerified &&
        existing.createdAt < unverifiedCutoff();
      if (!stale) throw emailTaken();
      await users.deleteStaleUnverified(unverifiedCutoff(), email);
    }

    const passwordHash = await hashNewPassword(password);
    const sentAt = now();
    const verification = createVerificationCode(sentAt);
    let user: User;
    try {
      user = await users.create({
        name,
        email,
        passwordHash,
        verificationCodeHash: verification.hash,
        verificationCodeExpiresAt: verification.expiresAt,
        verificationCodeSentAt: sentAt,
      });
    } catch (error) {
      if (error instanceof EmailTakenError) throw emailTaken();
      throw error;
    }

    sendInBackground(
      mailer.sendVerification(user.email, verification.code),
      { userId: user.id },
      "Background verification email failed",
    );

    return { name, email };
  };

  const verifyEmail = async (
    email: string,
    code: string,
  ): Promise<AuthResult> => {
    // Count the attempt atomically before checking the code, so parallel
    // guesses can't get past the attempt limit.
    const user = await users.registerVerificationAttempt(email, now());

    if (!user?.verificationCodeHash) {
      throw AppError.badRequest("Invalid or expired verification code");
    }

    if (user.verificationAttempts > MAX_VERIFICATION_ATTEMPTS) {
      throw AppError.badRequest(
        "Too many attempts. Request a new verification code",
        "VERIFICATION_LOCKED",
      );
    }

    if (!hashesMatch(user.verificationCodeHash, hashToken(code))) {
      throw AppError.badRequest("Invalid or expired verification code");
    }

    const verified = await users.markVerified(user.id, now());
    if (!verified) {
      throw AppError.badRequest("Invalid or expired verification code");
    }

    sendInBackground(
      mailer.sendWelcome(verified.email, verified.name),
      { userId: verified.id },
      "Background welcome email failed",
    );

    return { user: toPublicUser(verified), tokens: issueTokens(verified, now()) };
  };

  const resendVerification = async (email: string): Promise<void> => {
    const user = await users.findByEmail(email);
    if (!user || user.isVerified) return;

    // Each code allows MAX_VERIFICATION_ATTEMPTS guesses, so codes must be
    // rate limited too or resending would allow unlimited guessing.
    const sentAt = now();
    const verification = createVerificationCode(sentAt);
    const issued = await users.issueVerificationCode(
      user.id,
      { hash: verification.hash, expiresAt: verification.expiresAt },
      sentAt,
      VERIFICATION_CODE_SEND_POLICY,
    );
    if (!issued) {
      throw AppError.tooManyRequests(
        "Please wait before requesting another verification code",
        "RESEND_LIMITED",
      );
    }

    sendInBackground(
      mailer.sendVerification(user.email, verification.code),
      { userId: user.id },
      "Background verification email failed",
    );
  };

  const login = async (input: LoginInput): Promise<AuthResult> => {
    const { email, password } = input;

    const user = await users.findByEmail(email);
    const passwordHash = user?.passwordHash ?? (await getDummyPasswordHash());
    const ok = await passwordHasher.verify(passwordHash, password);

    if (!user || !ok) {
      throw AppError.unauthorized("Invalid credentials", "INVALID_CREDENTIALS");
    }

    // Upgrade hashes made with an older algorithm/parameters while we have
    // the plaintext. Best effort: a failure here must not block the login.
    if (passwordHasher.needsRehash(user.passwordHash)) {
      try {
        await users.replacePasswordHash(
          user.id,
          user.passwordHash,
          await passwordHasher.hash(password),
        );
      } catch (error) {
        logger.warn({ err: error, userId: user.id }, "Password rehash failed");
      }
    }

    if (!user.isVerified) {
      throw AppError.forbidden(
        "Please verify your email before logging in",
        "EMAIL_NOT_VERIFIED",
      );
    }

    const updated = (await users.recordLogin(user.id, now())) ?? user;
    return { user: toPublicUser(updated), tokens: issueTokens(updated, now()) };
  };

  /**
   * Does the work of a password reset request. Request handlers should call
   * `requestPasswordReset` instead.
   */
  const forgotPassword = async (email: string): Promise<void> => {
    const user = await users.findByEmail(email);
    if (!user) return;

    const resetToken = randomBytes(32).toString("base64url");
    await users.setResetToken(user.id, {
      hash: hashToken(resetToken),
      expiresAt: new Date(now().getTime() + RESET_TOKEN_TTL_MS),
    });

    const resetURL = `${clientUrl}/reset-password/${resetToken}`;
    sendInBackground(
      mailer.sendPasswordReset(user.email, resetURL),
      { userId: user.id },
      "Background password reset email failed",
    );
  };

  /**
   * Starts `forgotPassword` in the background and returns at once, so the
   * response time is the same whether or not the email has an account
   * (otherwise the extra DB write would reveal which emails are registered).
   */
  const requestPasswordReset = (email: string): void => {
    fireAndForget(forgotPassword(email), (error) => {
      logger.error({ err: error }, "Background password reset request failed");
    });
  };

  const resetPassword = async (
    token: string,
    password: string,
  ): Promise<void> => {
    const tokenHash = hashToken(token);
    const user = await users.findByValidResetToken(tokenHash, now());
    if (!user) throw AppError.badRequest("Invalid or expired reset token");

    const updated = await users.completePasswordReset(
      user.id,
      tokenHash,
      await hashNewPassword(password),
    );
    // Another request used the same token first.
    if (!updated) throw AppError.badRequest("Invalid or expired reset token");

    sendInBackground(
      mailer.sendResetSuccess(updated.email),
      { userId: updated.id },
      "Background reset success email failed",
    );
  };

  /**
   * Exchanges a valid refresh token for new access + refresh tokens. Stateless:
   * nothing is stored, so the only way to invalidate refresh tokens early is
   * bumping `tokenVersion` (logout-all, password reset), which ends every
   * session of the user.
   */
  const refresh = async (refreshToken: string | undefined): Promise<AuthResult> => {
    if (!refreshToken) throw invalidRefreshToken();

    let payload: { userId: string; ver: number; sst: number };
    try {
      payload = verifyRefreshToken(refreshToken, now());
    } catch {
      throw invalidRefreshToken();
    }

    const user = await users.findById(payload.userId);
    if (!user || !user.isVerified || user.tokenVersion !== payload.ver) {
      throw invalidRefreshToken();
    }

    return {
      user: toPublicUser(user),
      tokens: issueTokens(user, new Date(payload.sst * 1000)),
    };
  };

  const checkAuth = async (userId: string): Promise<{ user: PublicUser }> => {
    const user = await users.findById(userId);
    if (!user) throw AppError.unauthorized("User not found");
    return { user: toPublicUser(user) };
  };

  /** Signs the user out everywhere by invalidating all issued JWTs. */
  const logoutAll = async (userId: string): Promise<void> => {
    const user = await users.revokeSessions(userId);
    if (!user) throw AppError.unauthorized("User not found");
  };

  /** Deletes unverified accounts older than the TTL. Run periodically. */
  const purgeStaleUnverified = (): Promise<number> =>
    users.deleteStaleUnverified(unverifiedCutoff());

  return {
    signup,
    verifyEmail,
    resendVerification,
    login,
    forgotPassword,
    requestPasswordReset,
    resetPassword,
    checkAuth,
    logoutAll,
    refresh,
    purgeStaleUnverified,
  };
};

export type AuthService = ReturnType<typeof createAuthService>;
