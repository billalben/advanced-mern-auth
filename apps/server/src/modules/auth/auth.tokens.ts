import { randomInt } from "node:crypto";
import type { CookieOptions, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { AUTH_BASE_PATH } from "../../config/routes";
import { hashToken } from "../../shared/crypto/hashToken";
import {
  ACCESS_TOKEN_TTL_MS,
  JWT_AUDIENCE,
  JWT_ISSUER,
  REFRESH_TOKEN_TTL_MS,
  SESSION_MAX_AGE_MS,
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

// ---------------------------------------------------------------------------
// Access token (short-lived JWT)
// ---------------------------------------------------------------------------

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
    expiresIn: Math.floor(ACCESS_TOKEN_TTL_MS / 1000),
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

// ---------------------------------------------------------------------------
// Refresh token (long-lived JWT, stateless: nothing is stored server-side)
// ---------------------------------------------------------------------------

// A separate audience keeps the two token kinds apart: an access token is
// never accepted as a refresh token, nor the other way around.
const REFRESH_AUDIENCE = `${JWT_AUDIENCE}:refresh`;

export interface RefreshTokenPayload {
  userId: string;
  ver: number;
  /** Session start (login time), Unix seconds; carried over on every refresh. */
  sst: number;
}

/**
 * Signs a refresh token valid for `REFRESH_TOKEN_TTL_MS`, but never past
 * `SESSION_MAX_AGE_MS` after the session started.
 * @returns the token and how long it is valid (for the cookie's max age).
 */
export const signRefreshToken = (
  userId: string,
  tokenVersion: number,
  sessionStartedAt: Date,
  now: Date,
): { token: string; maxAgeMs: number } => {
  const sessionEndsAt = sessionStartedAt.getTime() + SESSION_MAX_AGE_MS;
  const maxAgeMs = Math.min(REFRESH_TOKEN_TTL_MS, sessionEndsAt - now.getTime());
  const sst = Math.floor(sessionStartedAt.getTime() / 1000);
  const iat = Math.floor(now.getTime() / 1000);

  const token = jwt.sign(
    { userId, ver: tokenVersion, sst, iat } satisfies RefreshTokenPayload & { iat: number },
    env.JWT_SECRET,
    {
      algorithm: JWT_ALGORITHM,
      expiresIn: Math.max(Math.floor(maxAgeMs / 1000), 0),
      issuer: JWT_ISSUER,
      audience: REFRESH_AUDIENCE,
    },
  );
  return { token, maxAgeMs };
};

/**
 * Verifies a refresh token at `now`. Throws when it is invalid, expired, or
 * its session is older than `SESSION_MAX_AGE_MS`.
 */
export const verifyRefreshToken = (token: string, now: Date): RefreshTokenPayload => {
  const payload = jwt.verify(token, env.JWT_SECRET, {
    algorithms: [JWT_ALGORITHM],
    issuer: JWT_ISSUER,
    audience: REFRESH_AUDIENCE,
    clockTimestamp: Math.floor(now.getTime() / 1000),
  }) as Partial<RefreshTokenPayload>;

  const { userId, ver, sst } = payload;
  if (typeof userId !== "string" || typeof ver !== "number" || typeof sst !== "number") {
    throw new Error("Malformed refresh token");
  }
  if (now.getTime() - sst * 1000 >= SESSION_MAX_AGE_MS) {
    throw new Error("Session too old");
  }
  return { userId, ver, sst };
};

// ---------------------------------------------------------------------------
// Cookies
// ---------------------------------------------------------------------------

/**
 * Access cookie. In production it uses the `__Host-` prefix: browsers then
 * require `Secure`, `Path=/` and no `Domain`, so a subdomain can't set or
 * shadow it. Plain HTTP development can't use the prefix.
 */
export const getAuthCookieName = (isProduction: boolean): string =>
  isProduction ? "__Host-token" : "token";

export const getAuthCookieOptions = (isProduction: boolean): CookieOptions => ({
  httpOnly: true,
  secure: isProduction,
  sameSite: "strict",
  path: "/",
});

/**
 * Refresh cookie. Scoped to the auth routes (`Path`), so it is never sent to
 * the rest of the API. `__Host-` requires `Path=/`, so production uses the
 * `__Secure-` prefix (still forces `Secure`).
 */
export const getRefreshCookieName = (isProduction: boolean): string =>
  isProduction ? "__Secure-refresh" : "refresh";

export const getRefreshCookieOptions = (isProduction: boolean): CookieOptions => ({
  httpOnly: true,
  secure: isProduction,
  sameSite: "strict",
  path: AUTH_BASE_PATH,
});

const isProduction = env.NODE_ENV === "production";
export const AUTH_COOKIE_NAME = getAuthCookieName(isProduction);
export const REFRESH_COOKIE_NAME = getRefreshCookieName(isProduction);
const authCookieOptions = getAuthCookieOptions(isProduction);
const refreshCookieOptions = getRefreshCookieOptions(isProduction);

const readCookie = (req: Request, name: string): string | undefined => {
  const value: unknown = req.cookies?.[name];
  return typeof value === "string" && value !== "" ? value : undefined;
};

export const readAuthCookie = (req: Request): string | undefined =>
  readCookie(req, AUTH_COOKIE_NAME);

export const readRefreshCookie = (req: Request): string | undefined =>
  readCookie(req, REFRESH_COOKIE_NAME);

export const setAuthCookie = (res: Response, token: string): void => {
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...authCookieOptions,
    maxAge: ACCESS_TOKEN_TTL_MS,
  });
};

/** Clears with the same attributes it was set with, or browsers keep it. */
export const clearAuthCookie = (res: Response): void => {
  res.clearCookie(AUTH_COOKIE_NAME, authCookieOptions);
};

/** The tokens of a session, as the service hands them to controllers. */
export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
  /** Remaining session lifetime, for the refresh cookie's max age. */
  refreshTokenMaxAgeMs: number;
}

export const setSessionCookies = (res: Response, tokens: SessionTokens): void => {
  setAuthCookie(res, tokens.accessToken);
  res.cookie(REFRESH_COOKIE_NAME, tokens.refreshToken, {
    ...refreshCookieOptions,
    maxAge: tokens.refreshTokenMaxAgeMs,
  });
};

export const clearSessionCookies = (res: Response): void => {
  clearAuthCookie(res);
  res.clearCookie(REFRESH_COOKIE_NAME, refreshCookieOptions);
};
