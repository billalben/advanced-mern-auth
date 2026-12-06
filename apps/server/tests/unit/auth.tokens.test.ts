import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { env } from "../../src/config/env";
import {
  AUTH_COOKIE_MAX_AGE_MS,
  JWT_AUDIENCE,
  JWT_ISSUER,
  VERIFICATION_TOKEN_TTL_MS,
} from "../../src/modules/auth/auth.constants";
import {
  clearAuthCookie,
  createVerificationCode,
  getAuthCookieName,
  getAuthCookieOptions,
  setAuthCookie,
  signAuthToken,
  verifyAuthToken,
} from "../../src/modules/auth/auth.tokens";
import { hashToken } from "../../src/shared/crypto/hashToken";
import { createFakeResponse } from "../helpers/fakes";

describe("createVerificationCode", () => {
  it("creates a six-digit code, persists only its hash, and expires in one hour", () => {
    const before = Date.now();
    const verification = createVerificationCode();

    expect(verification.code).toMatch(/^\d{6}$/);
    expect(verification.hash).toBe(hashToken(verification.code));
    expect(verification.hash).not.toBe(verification.code);
    expect(verification.expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + VERIFICATION_TOKEN_TTL_MS - 1_000,
    );
    expect(verification.expiresAt.getTime()).toBeLessThanOrEqual(
      Date.now() + VERIFICATION_TOKEN_TTL_MS + 1_000,
    );
  });
});

describe("auth tokens", () => {
  it("signs and verifies the user id and token version", () => {
    const token = signAuthToken("user-1", 3);

    expect(verifyAuthToken(token)).toMatchObject({
      userId: "user-1",
      ver: 3,
    });
  });

  it("rejects a tampered token", () => {
    expect(() => verifyAuthToken("not-a-jwt")).toThrow();
  });

  it("rejects a token signed with another secret", () => {
    const foreign = jwt.sign(
      { userId: "user-1", ver: 0 },
      "another-secret-at-least-32-characters-long",
      { expiresIn: "1d" },
    );

    expect(() => verifyAuthToken(foreign)).toThrow();
  });

  it("binds tokens to this issuer and audience with HS256", () => {
    const decoded = jwt.decode(signAuthToken("user-1", 0), { complete: true });
    expect(decoded?.header.alg).toBe("HS256");
    expect(decoded?.payload).toMatchObject({ iss: JWT_ISSUER, aud: JWT_AUDIENCE });
  });

  it.each([
    ["no issuer or audience", {}],
    ["another issuer", { issuer: "someone-else", audience: JWT_AUDIENCE }],
    ["another audience", { issuer: JWT_ISSUER, audience: "someone-else" }],
  ])("rejects a token with %s", (_label, options) => {
    const token = jwt.sign({ userId: "user-1", ver: 0 }, env.JWT_SECRET, {
      expiresIn: "1d",
      ...options,
    });
    expect(() => verifyAuthToken(token)).toThrow();
  });

  it("rejects a token signed with a different algorithm", () => {
    const token = jwt.sign({ userId: "user-1", ver: 0 }, env.JWT_SECRET, {
      algorithm: "HS512",
      expiresIn: "1d",
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    expect(() => verifyAuthToken(token)).toThrow();
  });
});

describe("auth cookie", () => {
  it("sets an httpOnly, strict, path=/ cookie with a max age", () => {
    const res = createFakeResponse();

    setAuthCookie(res, "jwt-token");

    expect(res.cookie).toHaveBeenCalledWith("token", "jwt-token", {
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
      maxAge: AUTH_COOKIE_MAX_AGE_MS,
    });
  });

  it("clears the cookie with the same attributes it was set with", () => {
    const res = createFakeResponse();

    clearAuthCookie(res);

    expect(res.clearCookie).toHaveBeenCalledWith("token", {
      httpOnly: true,
      secure: false,
      sameSite: "strict",
      path: "/",
    });
  });

  it("uses a Secure __Host- cookie in production", () => {
    expect(getAuthCookieName(true)).toBe("__Host-token");
    expect(getAuthCookieOptions(true)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: "strict",
      path: "/",
    });
    expect(getAuthCookieName(false)).toBe("token");
  });
});
