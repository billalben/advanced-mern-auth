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
    ["too short", "Abcde1!"],
    ["over 72 bytes", `Password1!${"a".repeat(63)}`],
    ["over 72 bytes with multi-byte characters", `Password1!${"é".repeat(32)}`],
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
  it("accepts exactly 8 characters and exactly 72 bytes", () => {
    for (const password of ["Abcdef1!", `Password1!${"a".repeat(62)}`]) {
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

  it("caps the login password at 72 bytes", () => {
    const parse = (password: string) =>
      loginSchema.safeParse({ body: { email: valid.email, password } }).success;
    expect(parse("x".repeat(72))).toBe(true);
    expect(parse("x".repeat(73))).toBe(false);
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
