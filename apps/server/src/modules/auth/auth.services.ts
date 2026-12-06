import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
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
import { BCRYPT_ROUNDS, RESET_TOKEN_TTL_MS } from "./auth.constants";
import { createVerificationCode, signAuthToken } from "./auth.tokens";
import { toPublicUser, type PublicUserSource } from "./auth.mappers";

const toPublic = (user: UserDoc): PublicUser =>
  toPublicUser(user.toObject() as unknown as PublicUserSource);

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

  const user = await User.create({
    name,
    email,
    password: hashedPassword,
    verificationTokenHash: verification.hash,
    verificationTokenExpiresAt: verification.expiresAt,
  });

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

export const verifyEmail = async (code: string): Promise<AuthResult> => {
  const user = await User.findOne({
    verificationTokenHash: hashToken(code),
    verificationTokenExpiresAt: { $gt: new Date() },
  });

  if (!user) {
    throw AppError.badRequest("Invalid or expired verification code");
  }

  user.isVerified = true;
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
  if (!user) throw AppError.badRequest("Invalid credentials");

  const ok = await bcrypt.compare(password, user.password);
  if (!ok) throw AppError.badRequest("Invalid credentials");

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
  if (!user) throw AppError.badRequest("User not found");

  return { user: toPublic(user) };
};
