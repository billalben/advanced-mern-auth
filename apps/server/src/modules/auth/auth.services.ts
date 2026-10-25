import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes, randomInt } from "node:crypto";
import type { Response } from "express";
import { env } from "../../config/env";
import { logger } from "../../config/logger";
import { AppError } from "../../shared/errors/AppError";
import { hashToken } from "../../shared/crypto/hashToken";
import { User, type UserDoc } from "./models/user.model";
import {
  sendPasswordResetEmail,
  sendResetSuccessEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} from "./email/senders";
import type { LoginInput, SignupInput } from "./auth.schemas";
import type { PublicUser } from "./auth.types";

const TOKEN_EXPIRATION = "1d";
const COOKIE_EXPIRATION_MS = 86_400_000; // 1 day
const VERIFICATION_TOKEN_TTL_MS = 3_600_000; // 1 hour
const RESET_TOKEN_TTL_MS = 1_800_000; // 30 minutes
const BCRYPT_ROUNDS = 12;

interface VerificationCode {
  code: string;
  hash: string;
  expiresAt: Date;
}

const createVerificationCode = (): VerificationCode => {
  const code = randomInt(100_000, 1_000_000).toString();
  return {
    code,
    hash: hashToken(code),
    expiresAt: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
  };
};

const signAuthToken = (userId: string, tokenVersion: number): string => {
  return jwt.sign({ userId, ver: tokenVersion }, env.JWT_SECRET, {
    expiresIn: TOKEN_EXPIRATION,
  });
};

const setAuthCookie = (res: Response, token: string): void => {
  res.cookie("token", token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: COOKIE_EXPIRATION_MS,
  });
};

const toPublicUser = (user: UserDoc): PublicUser => {
  const doc = user as unknown as {
    toObject: () => Record<string, unknown>;
  };
  const obj = doc.toObject();
  const id = obj._id as { toString: () => string };
  const createdAt = obj.createdAt as Date;
  const lastLogin = obj.lastLogin as Date;
  return {
    id: id.toString(),
    email: obj.email as string,
    name: obj.name as string,
    isVerified: obj.isVerified as boolean,
    createdAt,
    lastLogin,
  };
};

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

  void sendVerificationEmail(user.email, verification.code).catch((error) => {
    logger.error(
      { err: error, email: user.email, userId: user._id },
      "Background verification email failed",
    );
  });

  return { name, email };
};

export const verifyEmail = async (
  res: Response,
  code: string,
): Promise<{ user: PublicUser }> => {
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

  setAuthCookie(
    res,
    signAuthToken(user._id.toString(), user.tokenVersion ?? 0),
  );

  void sendWelcomeEmail(user.email, user.name).catch((error) => {
    logger.error(
      { err: error, email: user.email, userId: user._id },
      "Background welcome email failed",
    );
  });

  return { user: toPublicUser(user) };
};

export const resendVerification = async (email: string): Promise<void> => {
  const user = await User.findOne({ email });
  if (!user || user.isVerified) return;

  const verification = createVerificationCode();
  user.verificationTokenHash = verification.hash;
  user.verificationTokenExpiresAt = verification.expiresAt;
  await user.save();

  void sendVerificationEmail(user.email, verification.code).catch((error) => {
    logger.error(
      { err: error, email: user.email, userId: user._id },
      "Background verification email failed",
    );
  });
};

export const login = async (
  res: Response,
  input: LoginInput,
): Promise<{ user: PublicUser }> => {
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
  setAuthCookie(res, token);

  user.lastLogin = new Date();
  await user.save();

  return { user: toPublicUser(user) };
};

export const logout = (res: Response): void => {
  res.clearCookie("token");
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
  void sendPasswordResetEmail(user.email, resetURL).catch((error) => {
    logger.error(
      { err: error, email: user.email },
      "Background password reset email failed",
    );
  });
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

  void sendResetSuccessEmail(user.email).catch((error) => {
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

  return { user: toPublicUser(user) };
};
