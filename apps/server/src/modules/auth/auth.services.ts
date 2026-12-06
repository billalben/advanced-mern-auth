import bcrypt from "bcryptjs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { logger } from "../../config/logger";
import { AppError } from "../../shared/errors/AppError";
import { fireAndForget } from "../../shared/async/fireAndForget";
import { hashToken } from "../../shared/crypto/hashToken";
import type { LoginInput, SignupInput } from "./auth.schemas";
import type { AuthResult, PublicUser } from "./auth.types";
import {
  BCRYPT_ROUNDS,
  MAX_VERIFICATION_ATTEMPTS,
  RESET_TOKEN_TTL_MS,
  UNVERIFIED_ACCOUNT_TTL_MS,
  VERIFICATION_CODE_SEND_POLICY,
} from "./auth.constants";
import { createVerificationCode, signAuthToken } from "./auth.tokens";
import { toPublicUser } from "./auth.mappers";
import type { AuthMailer } from "./auth.mailer";
import type { User } from "./user.entity";
import { EmailTakenError, type UserRepository } from "./user.repository";

export interface AuthServiceDeps {
  users: UserRepository;
  mailer: AuthMailer;
  /** Base URL of the client app, used to build password reset links. */
  clientUrl: string;
  /** Current time; injectable so tests can move past cooldowns/expiry. */
  now?: () => Date;
}

const hashesMatch = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

// Compared against when the email is unknown, so a missing account takes as
// long to reject as a wrong password (prevents account discovery by timing).
let dummyPasswordHash: Promise<string> | undefined;
const getDummyPasswordHash = (): Promise<string> =>
  (dummyPasswordHash ??= bcrypt.hash(
    randomBytes(16).toString("hex"),
    BCRYPT_ROUNDS,
  ));

const emailTaken = (): AppError =>
  AppError.conflict("User already exists", "EMAIL_TAKEN");

const issueToken = (user: User): string =>
  signAuthToken(user.id, user.tokenVersion);

export const createAuthService = ({
  users,
  mailer,
  clientUrl,
  now = () => new Date(),
}: AuthServiceDeps) => {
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

    const sentAt = now();
    const verification = createVerificationCode(sentAt);
    let user: User;
    try {
      user = await users.create({
        name,
        email,
        passwordHash: await bcrypt.hash(password, BCRYPT_ROUNDS),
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

    return { user: toPublicUser(verified), token: issueToken(verified) };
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
    const ok = await bcrypt.compare(password, passwordHash);

    if (!user || !ok) {
      throw AppError.unauthorized("Invalid credentials", "INVALID_CREDENTIALS");
    }

    if (!user.isVerified) {
      throw AppError.forbidden(
        "Please verify your email before logging in",
        "EMAIL_NOT_VERIFIED",
      );
    }

    const updated = (await users.recordLogin(user.id, now())) ?? user;
    return { user: toPublicUser(updated), token: issueToken(updated) };
  };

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
      await bcrypt.hash(password, BCRYPT_ROUNDS),
    );
    // Another request used the same token first.
    if (!updated) throw AppError.badRequest("Invalid or expired reset token");

    sendInBackground(
      mailer.sendResetSuccess(updated.email),
      { userId: updated.id },
      "Background reset success email failed",
    );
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
    resetPassword,
    checkAuth,
    logoutAll,
    purgeStaleUnverified,
  };
};

export type AuthService = ReturnType<typeof createAuthService>;
