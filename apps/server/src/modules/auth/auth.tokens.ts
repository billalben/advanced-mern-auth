import { randomInt } from "node:crypto";
import type { Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { hashToken } from "../../shared/crypto/hashToken";
import {
  AUTH_COOKIE_MAX_AGE_MS,
  AUTH_TOKEN_EXPIRATION,
  VERIFICATION_TOKEN_TTL_MS,
} from "./auth.constants";

export interface AuthTokenPayload {
  userId: string;
  ver?: number;
}

export interface VerificationCode {
  code: string;
  hash: string;
  expiresAt: Date;
}

export const createVerificationCode = (): VerificationCode => {
  const code = randomInt(100_000, 1_000_000).toString();
  return {
    code,
    hash: hashToken(code),
    expiresAt: new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS),
  };
};

export const signAuthToken = (
  userId: string,
  tokenVersion: number,
): string => {
  return jwt.sign({ userId, ver: tokenVersion }, env.JWT_SECRET, {
    expiresIn: AUTH_TOKEN_EXPIRATION,
  });
};

export const verifyAuthToken = (token: string): AuthTokenPayload => {
  return jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
};

export const setAuthCookie = (res: Response, token: string): void => {
  res.cookie("token", token, {
    httpOnly: true,
    secure: env.NODE_ENV === "production",
    sameSite: "strict",
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
  });
};

export const clearAuthCookie = (res: Response): void => {
  res.clearCookie("token");
};
