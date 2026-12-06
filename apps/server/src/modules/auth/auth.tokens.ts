import { randomInt } from "node:crypto";
import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { hashToken } from "../../shared/crypto/hashToken";
import {
  AUTH_COOKIE_MAX_AGE_MS,
  AUTH_TOKEN_EXPIRATION,
  JWT_AUDIENCE,
  JWT_ISSUER,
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

export const createVerificationCode = (
  now: Date = new Date(),
): VerificationCode => {
  const code = randomInt(100_000, 1_000_000).toString();
  return {
    code,
    hash: hashToken(code),
    expiresAt: new Date(now.getTime() + VERIFICATION_TOKEN_TTL_MS),
  };
};

// Only HS256 is ever issued or accepted, and only tokens minted by this
// server for this app (iss/aud), so a token signed for another service that
// happens to share the secret is rejected.
const JWT_ALGORITHM = "HS256";

export const signAuthToken = (
  userId: string,
  tokenVersion: number,
): string => {
  return jwt.sign({ userId, ver: tokenVersion }, env.JWT_SECRET, {
    algorithm: JWT_ALGORITHM,
    expiresIn: AUTH_TOKEN_EXPIRATION,
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  });
};

export const verifyAuthToken = (token: string): AuthTokenPayload => {
  return jwt.verify(token, env.JWT_SECRET, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
  }) as AuthTokenPayload;
};

/**
 * In production the cookie uses the `__Host-` prefix: browsers then require
 * `Secure`, `Path=/` and no `Domain`, so a subdomain can't set or shadow it.
 * Plain HTTP development can't use the prefix.
 */
export const getAuthCookieName = (isProduction: boolean): string =>
  isProduction ? "__Host-token" : "token";

export const getAuthCookieOptions = (isProduction: boolean): CookieOptions => ({
  httpOnly: true,
  secure: isProduction,
  sameSite: "strict",
  path: "/",
});

const isProduction = env.NODE_ENV === "production";
export const AUTH_COOKIE_NAME = getAuthCookieName(isProduction);
const cookieOptions = getAuthCookieOptions(isProduction);

export const readAuthCookie = (req: Request): string | undefined => {
  const value: unknown = req.cookies?.[AUTH_COOKIE_NAME];
  return typeof value === "string" && value !== "" ? value : undefined;
};

export const setAuthCookie = (res: Response, token: string): void => {
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...cookieOptions,
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
  });
};

/** Clears with the same attributes it was set with, or browsers keep it. */
export const clearAuthCookie = (res: Response): void => {
  res.clearCookie(AUTH_COOKIE_NAME, cookieOptions);
};
