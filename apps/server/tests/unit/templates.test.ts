import { describe, expect, it } from "vitest";
import {
  RESET_TOKEN_TTL_MS,
  VERIFICATION_TOKEN_TTL_MS,
} from "../../src/modules/auth/auth.constants";
import {
  formatDuration,
  passwordResetEmail,
  passwordResetSuccessEmail,
  verificationEmail,
  welcomeEmail,
} from "../../src/modules/auth/email/templates";

describe("formatDuration", () => {
  it.each([
    [3_600_000, "1 hour"],
    [7_200_000, "2 hours"],
    [1_800_000, "30 minutes"],
    [60_000, "1 minute"],
    [86_400_000, "1 day"],
    [90_000, "90 seconds"],
  ])("formats %i ms as %s", (ms, expected) => {
    expect(formatDuration(ms)).toBe(expected);
  });
});

describe("email templates", () => {
  it("state the real TTLs from auth.constants", () => {
    expect(verificationEmail("123456").html).toContain(
      formatDuration(VERIFICATION_TOKEN_TTL_MS),
    );
    expect(passwordResetEmail("https://app.example/r/x").html).toContain(
      formatDuration(RESET_TOKEN_TTL_MS),
    );
    expect(verificationEmail("123456", 120_000).text).toContain("2 minutes");
  });

  it("escape every interpolated value", () => {
    const evil = '"><script>alert(1)</script>';
    for (const { html } of [
      verificationEmail(evil),
      welcomeEmail(evil),
      passwordResetEmail(evil),
    ]) {
      expect(html).not.toContain("<script>");
      expect(html).toContain("&lt;script&gt;");
    }
  });

  it("include a plain-text version with the code, name, and link", () => {
    expect(verificationEmail("123456").text).toContain("123456");
    expect(welcomeEmail("Zoë").text).toContain("Hi Zoë,");
    expect(passwordResetEmail("https://app.example/r/x").text).toContain(
      "https://app.example/r/x",
    );
    expect(passwordResetSuccessEmail().text).toContain("successfully reset");
    expect(verificationEmail("123456").text).not.toMatch(/<[a-z]/i);
  });
});
