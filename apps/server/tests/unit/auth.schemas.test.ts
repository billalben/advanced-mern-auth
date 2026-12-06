import { describe, expect, it } from "vitest";
import {
  loginSchema,
  resetPasswordSchema,
  signupSchema,
  verifyEmailSchema,
} from "../../src/modules/auth/auth.schemas";

const parseSignup = (body: unknown) => signupSchema.safeParse({ body });

describe("signupSchema", () => {
  it("accepts a valid signup", () => {
    const result = parseSignup({
      name: "Test",
      email: "user@example.com",
      password: "Password1!",
    });

    expect(result.success).toBe(true);
  });

  it("normalizes email by trimming and lowercasing", () => {
    const result = parseSignup({
      name: "Test",
      email: "  USER@Example.COM ",
      password: "Password1!",
    });

    if (!result.success) throw new Error("Expected a valid signup");
    expect(result.data.body.email).toBe("user@example.com");
  });

  it.each([
    ["too short", "Ab1!"],
    ["without a letter", "123456!"],
    ["without a number", "Password!"],
    ["without a special character", "Password1"],
  ])("rejects a password %s", (_label, password) => {
    expect(
      parseSignup({
        name: "Test",
        email: "user@example.com",
        password,
      }).success,
    ).toBe(false);
  });

  it("requires a name", () => {
    expect(
      parseSignup({
        name: "",
        email: "user@example.com",
        password: "Password1!",
      }).success,
    ).toBe(false);
  });
});

describe("loginSchema", () => {
  it("normalizes email and accepts an existing weak password", () => {
    const result = loginSchema.safeParse({
      body: { email: " USER@Example.COM ", password: "x" },
    });

    if (!result.success) throw new Error("Expected a valid login");
    expect(result.data.body.email).toBe("user@example.com");
  });
});

describe("verifyEmailSchema", () => {
  it("accepts exactly six digits", () => {
    expect(verifyEmailSchema.safeParse({ body: { code: "123456" } }).success).toBe(
      true,
    );
  });

  it.each(["12345", "1234567", "abcdef", ""])("rejects %s", (code) => {
    expect(verifyEmailSchema.safeParse({ body: { code } }).success).toBe(false);
  });
});

describe("resetPasswordSchema", () => {
  it("requires both the token param and a strong password", () => {
    expect(
      resetPasswordSchema.safeParse({
        params: { token: "abc" },
        body: { password: "Password1!" },
      }).success,
    ).toBe(true);

    expect(
      resetPasswordSchema.safeParse({
        params: {},
        body: { password: "Password1!" },
      }).success,
    ).toBe(false);

    expect(
      resetPasswordSchema.safeParse({
        params: { token: "abc" },
        body: { password: "weak" },
      }).success,
    ).toBe(false);
  });
});
