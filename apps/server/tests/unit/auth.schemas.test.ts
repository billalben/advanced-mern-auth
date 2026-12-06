import { describe, expect, it } from "vitest";
import {
  PASSWORD_MAX_BYTES,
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
    ["too short", "Abcde1!"],
    ["over the byte limit", `Password1!${"a".repeat(PASSWORD_MAX_BYTES - 9)}`],
    // "é" is 2 bytes in UTF-8, so this is short in characters but over in bytes.
    [
      "over the byte limit with multi-byte characters",
      `Password1!${"é".repeat(PASSWORD_MAX_BYTES / 2 - 4)}`,
    ],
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
  const email = "user@example.com";

  it("accepts an email with exactly six digits", () => {
    expect(
      verifyEmailSchema.safeParse({ body: { email, code: "123456" } }).success,
    ).toBe(true);
  });

  it("requires the email", () => {
    expect(
      verifyEmailSchema.safeParse({ body: { code: "123456" } }).success,
    ).toBe(false);
  });

  it.each(["12345", "1234567", "abcdef", ""])("rejects %s", (code) => {
    expect(
      verifyEmailSchema.safeParse({ body: { email, code } }).success,
    ).toBe(false);
  });
});

describe("password length limits", () => {
  it("accepts exactly 8 characters and exactly the byte limit", () => {
    for (const password of ["Abcdef1!", `Password1!${"a".repeat(PASSWORD_MAX_BYTES - 10)}`]) {
      expect(
        parseSignup({ name: "Test", email: "user@example.com", password })
          .success,
      ).toBe(true);
    }
  });
});

describe("input size limits", () => {
  const valid = { name: "Test", email: "user@example.com", password: "Password1!" };

  it("rejects a name over 100 characters and accepts exactly 100", () => {
    expect(parseSignup({ ...valid, name: "a".repeat(100) }).success).toBe(true);
    expect(parseSignup({ ...valid, name: "a".repeat(101) }).success).toBe(false);
  });

  it("rejects control characters in the name", () => {
    expect(parseSignup({ ...valid, name: "Evil\nName" }).success).toBe(false);
    expect(parseSignup({ ...valid, name: "Zoë O'Brien" }).success).toBe(true);
  });

  it("rejects an email over 254 characters", () => {
    const email = `${"a".repeat(64)}@${"b".repeat(185)}.com`;
    expect(email.length).toBe(254);
    expect(parseSignup({ ...valid, email }).success).toBe(true);
    expect(parseSignup({ ...valid, email: `a${email}` }).success).toBe(false);
  });

  it("caps the login password at the byte limit", () => {
    const parse = (password: string) =>
      loginSchema.safeParse({ body: { email: valid.email, password } }).success;
    expect(parse("x".repeat(PASSWORD_MAX_BYTES))).toBe(true);
    expect(parse("x".repeat(PASSWORD_MAX_BYTES + 1))).toBe(false);
  });

  it("rejects a new password that contains the email's local part", () => {
    const result = parseSignup({
      ...valid,
      email: "alice.smith@example.com",
      password: "ALICE.SMITH-2024!",
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({
        path: ["body", "password"],
        message: "Password must not contain your email",
      }),
    );
    // Very short local parts are ignored (too many false positives).
    expect(
      parseSignup({ ...valid, email: "al@example.com", password: "Total1!x" }).success,
    ).toBe(true);
  });
});

describe("resetPasswordSchema", () => {
  const TOKEN = "A".repeat(42) + "_";

  it("only accepts a 43-character base64url token", () => {
    const parse = (token: string) =>
      resetPasswordSchema.safeParse({
        params: { token },
        body: { password: "Password1!" },
      }).success;

    expect(parse(TOKEN)).toBe(true);
    expect(parse("abc")).toBe(false);
    expect(parse(`${TOKEN}A`)).toBe(false);
    expect(parse("A".repeat(42) + "=")).toBe(false);
  });

  it("requires both the token param and a strong password", () => {
    expect(
      resetPasswordSchema.safeParse({
        params: { token: TOKEN },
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
        params: { token: TOKEN },
        body: { password: "weak" },
      }).success,
    ).toBe(false);
  });
});
