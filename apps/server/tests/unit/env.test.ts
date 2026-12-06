import { describe, expect, it } from "vitest";
import { parseEnv } from "../../src/config/env.schema";

const validEnv = {
  MONGODB_URI: "mongodb://127.0.0.1:27017",
  JWT_SECRET: "x".repeat(32),
  CLIENT_URL: "http://localhost:5173",
  RESEND_API_KEY: "key",
  EMAIL_FROM_EMAIL: "no-reply@example.com",
  EMAIL_FROM_NAME: "Test App",
};

const parseValid = (overrides: Record<string, string> = {}) => {
  const result = parseEnv({ ...validEnv, ...overrides });
  if (!result.success) throw new Error("Expected valid env");
  return result.data;
};

describe("parseEnv", () => {
  it("applies defaults", () => {
    expect(parseValid()).toMatchObject({
      NODE_ENV: "development",
      PORT: 5011,
      EMAIL_PROVIDER: "resend",
      TRUST_PROXY: false,
    });
  });

  it.each([
    { value: "true", expected: true },
    { value: "false", expected: false },
    { value: "2", expected: 2 },
    { value: "loopback", expected: "loopback" },
  ])("transforms TRUST_PROXY=$value", ({ value, expected }) => {
    expect(parseValid({ TRUST_PROXY: value }).TRUST_PROXY).toBe(expected);
  });

  it.each([
    { label: "a short JWT secret", overrides: { JWT_SECRET: "short" } },
    { label: "a missing MONGODB_URI", overrides: { MONGODB_URI: "" } },
    { label: "an invalid CLIENT_URL", overrides: { CLIENT_URL: "not-a-url" } },
    { label: "an invalid EMAIL_PROVIDER", overrides: { EMAIL_PROVIDER: "smtp" } },
    { label: "a malformed EMAIL_FROM_EMAIL", overrides: { EMAIL_FROM_EMAIL: "not-an-email" } },
  ])("rejects $label", ({ overrides }) => {
    expect(parseEnv({ ...validEnv, ...overrides }).success).toBe(false);
  });

  it("accepts missing or blank email settings", () => {
    const { RESEND_API_KEY: _key, ...withoutKey } = validEnv;
    const missing = parseEnv(withoutKey);
    const blank = parseEnv({ ...validEnv, RESEND_API_KEY: "", EMAIL_FROM_EMAIL: "  " });

    if (!missing.success || !blank.success) {
      throw new Error("Expected email settings to be optional");
    }
    expect(missing.data.RESEND_API_KEY).toBeUndefined();
    expect(blank.data.RESEND_API_KEY).toBeUndefined();
    expect(blank.data.EMAIL_FROM_EMAIL).toBeUndefined();
  });
});
