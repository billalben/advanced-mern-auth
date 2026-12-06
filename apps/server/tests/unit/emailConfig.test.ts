import { describe, expect, it } from "vitest";
import { resolveEmailConfig } from "../../src/modules/auth/email/config";

const complete = {
  EMAIL_PROVIDER: "resend" as const,
  RESEND_API_KEY: "key",
  EMAIL_FROM_EMAIL: "no-reply@example.com",
  EMAIL_FROM_NAME: "Test App",
};

describe("resolveEmailConfig", () => {
  it("enables email when every setting is present", () => {
    expect(resolveEmailConfig(complete)).toEqual({
      enabled: true,
      provider: "resend",
      apiKey: "key",
      from: { email: "no-reply@example.com", name: "Test App" },
    });
  });

  it("disables email and lists what is missing", () => {
    expect(
      resolveEmailConfig({
        EMAIL_PROVIDER: "resend",
        RESEND_API_KEY: undefined,
        EMAIL_FROM_EMAIL: "no-reply@example.com",
        EMAIL_FROM_NAME: undefined,
      }),
    ).toEqual({
      enabled: false,
      missing: ["RESEND_API_KEY", "EMAIL_FROM_NAME"],
    });
  });
});
