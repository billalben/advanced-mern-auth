import bcrypt from "bcryptjs";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { AppError } from "../../shared/errors/AppError";
import { fireAndForget } from "../../shared/async/fireAndForget";
import { hashToken } from "../../shared/crypto/hashToken";
import { User, type UserDoc } from "./models/user.model";
import {
  sendPasswordResetEmail,
  sendResetSuccessEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} from "./email/senders";
import type { LoginInput, SignupInput } from "./auth.schemas";
import type { AuthResult, PublicUser } from "./auth.types";
import {
  BCRYPT_ROUNDS,
  MAX_VERIFICATION_ATTEMPTS,
  RESET_TOKEN_TTL_MS,
} from "./auth.constants";
import { createVerificationCode, signAuthToken } from "./auth.tokens";
import { toPublicUser, type PublicUserSource } from "./auth.mappers";

const toPublic = (user: UserDoc): PublicUser =>
  toPublicUser(user.toObject() as unknown as PublicUserSource);

const hashesMatch = (a: string, b: string): boolean => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000;

// Compared against when the email is unknown, so a missing account takes as
// long to reject as a wrong password (prevents account discovery by timing).
let dummyPasswordHash: Promise<string> | undefined;
const getDummyPasswordHash = (): Promise<string> =>
  (dummyPasswordHash ??= bcrypt.hash(
    randomBytes(16).toString("hex"),
    BCRYPT_ROUNDS,
  ));

export const signup = async (
  input: SignupInput,
): Promise<{ name: string; email: string }> => {
  const { name, email, password } = input;

  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw AppError.conflict("User already exists", "EMAIL_TAKEN");
  }

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const verification = createVerificationCode();

  let user: UserDoc;
  try {
    user = await User.create({
      name,
      email,
      password: hashedPassword,
      verificationTokenHash: verification.hash,
      verificationTokenExpiresAt: verification.expiresAt,
      verificationAttempts: 0,
    });
  } catch (error) {
    // Two signups for the same email can both pass the check above; the
    // unique index rejects the second one.
    if (isDuplicateKeyError(error)) {
      throw AppError.conflict("User already exists", "EMAIL_TAKEN");
    }
    throw error;
  }

  fireAndForget(
    sendVerificationEmail(user.email, verification.code),
    (error) => {
      logger.error(
        { err: error, email: user.email, userId: user._id },
        "Background verification email failed",
      );
    },
  );

  return { name, email };
};

export const verifyEmail = async (
  email: string,
  code: string,
): Promise<AuthResult> => {
  // Count the attempt atomically before checking the code, so parallel
  // guesses can't get past the attempt limit.
  const user = await User.findOneAndUpdate(
    {
      email,
      isVerified: false,
      verificationTokenExpiresAt: { $gt: new Date() },
    },
    { $inc: { verificationAttempts: 1 } },
    { new: true },
  ).select("+verificationTokenHash");

  if (!user?.verificationTokenHash) {
    throw AppError.badRequest("Invalid or expired verification code");
  }

  if ((user.verificationAttempts ?? 0) > MAX_VERIFICATION_ATTEMPTS) {
    throw AppError.badRequest(
      "Too many attempts. Request a new verification code",
      "VERIFICATION_LOCKED",
    );
  }

  if (!hashesMatch(user.verificationTokenHash, hashToken(code))) {
    throw AppError.badRequest("Invalid or expired verification code");
  }

  user.isVerified = true;
  user.verificationAttempts = 0;
  user.verificationTokenHash = null as unknown as string;
  user.verificationTokenExpiresAt = undefined as unknown as Date;
  user.lastLogin = new Date();
  await user.save();

  const token = signAuthToken(user._id.toString(), user.tokenVersion ?? 0);

  fireAndForget(sendWelcomeEmail(user.email, user.name), (error) => {
    logger.error(
      { err: error, email: user.email, userId: user._id },
      "Background welcome email failed",
    );
  });

  return { user: toPublic(user), token };
};

export const resendVerification = async (email: string): Promise<void> => {
  const user = await User.findOne({ email });
  if (!user || user.isVerified) return;

  const verification = createVerificationCode();
  user.verificationTokenHash = verification.hash;
  user.verificationTokenExpiresAt = verification.expiresAt;
  user.verificationAttempts = 0;
  await user.save();

  fireAndForget(
    sendVerificationEmail(user.email, verification.code),
    (error) => {
      logger.error(
        { err: error, email: user.email, userId: user._id },
        "Background verification email failed",
      );
    },
  );
};

export const login = async (input: LoginInput): Promise<AuthResult> => {
  const { email, password } = input;

  const user = await User.findOne({ email });
  const passwordHash = user?.password ?? (await getDummyPasswordHash());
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

  const token = signAuthToken(user._id.toString(), user.tokenVersion ?? 0);

  user.lastLogin = new Date();
  await user.save();

  return { user: toPublic(user), token };
};

export const forgotPassword = async (email: string): Promise<void> => {
  const user = await User.findOne({ email });
  if (!user) return;

  const resetToken = randomBytes(32).toString("base64url");
  const resetTokenExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);

  user.resetPasswordTokenHash = hashToken(resetToken);
  user.resetPasswordExpiresAt = resetTokenExpiresAt;
  await user.save();

  const resetURL = `${env.CLIENT_URL}/reset-password/${resetToken}`;
  fireAndForget(
    sendPasswordResetEmail(user.email, resetURL),
    (error) => {
      logger.error(
        { err: error, email: user.email },
        "Background password reset email failed",
      );
    },
  );
};

export const resetPassword = async (
  token: string,
  password: string,
): Promise<void> => {
  const user = await User.findOne({
    resetPasswordTokenHash: hashToken(token),
    resetPasswordExpiresAt: { $gt: new Date() },
  });

  if (!user) throw AppError.badRequest("Invalid or expired reset token");

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
  user.password = hashedPassword;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  user.resetPasswordTokenHash = null as unknown as string;
  user.resetPasswordExpiresAt = undefined as unknown as Date;
  await user.save();

  fireAndForget(sendResetSuccessEmail(user.email), (error) => {
    logger.error(
      { err: error, email: user.email },
      "Background reset success email failed",
    );
  });
};

export const checkAuth = async (
  userId: string,
): Promise<{ user: PublicUser }> => {
  const user = await User.findById(userId).select("-password");
  if (!user) throw AppError.unauthorized("User not found");

  return { user: toPublic(user) };
};
