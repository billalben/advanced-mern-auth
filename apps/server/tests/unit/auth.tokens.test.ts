import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { env } from "../../src/config/env";
import {
  AUTH_COOKIE_MAX_AGE_MS,
  VERIFICATION_TOKEN_TTL_MS,
} from "../../src/modules/auth/auth.constants";
import {
  clearAuthCookie,
  createVerificationCode,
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
});

describe("auth cookie", () => {
  it("sets an httpOnly, strict, non-secure cookie outside production", () => {
    const res = createFakeResponse();

    setAuthCookie(res, "jwt-token");

    expect(res.cookie).toHaveBeenCalledWith("token", "jwt-token", {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "strict",
      maxAge: AUTH_COOKIE_MAX_AGE_MS,
    });
  });

  it("clears the token cookie", () => {
    const res = createFakeResponse();

    clearAuthCookie(res);

    expect(res.clearCookie).toHaveBeenCalledWith("token");
  });
});
