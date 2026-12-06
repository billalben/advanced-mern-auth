import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/modules/auth/email/provider", () => ({
  emailProvider: { send: vi.fn().mockResolvedValue(undefined) },
}));

import { emailProvider } from "../../src/modules/auth/email/provider";
import {
  sendPasswordResetEmail,
  sendResetSuccessEmail,
  sendVerificationEmail,
  sendWelcomeEmail,
} from "../../src/modules/auth/email/senders";

const send = vi.mocked(emailProvider.send);

const lastMessage = () => {
  const call = send.mock.lastCall;
  if (!call) throw new Error("No email was sent");
  return call[0];
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe("email senders", () => {
  it("sends a verification email containing the code", async () => {
    await sendVerificationEmail("user@example.com", "123456");

    expect(lastMessage()).toMatchObject({
      from: { email: "no-reply@example.com", name: "Test App" },
      to: [{ email: "user@example.com" }],
      subject: "Verify your email",
    });
    expect(lastMessage().html).toContain("123456");
  });

  it("sends a welcome email containing the name", async () => {
    await sendWelcomeEmail("user@example.com", "Test");

    expect(lastMessage()).toMatchObject({
      subject: "Welcome to the app",
      to: [{ email: "user@example.com" }],
    });
    expect(lastMessage().html).toContain("Test");
  });

  it("escapes HTML in the welcome email name", async () => {
    await sendWelcomeEmail(
      "user@example.com",
      '<a href="https://evil.example">Click</a>',
    );

    const { html } = lastMessage();
    expect(html).not.toContain('<a href="https://evil.example">');
    expect(html).toContain("&lt;a href=&quot;https://evil.example&quot;&gt;");
  });

  it("sends a reset email containing the reset URL", async () => {
    const resetURL = "http://localhost:5173/reset-password/token";

    await sendPasswordResetEmail("user@example.com", resetURL);

    expect(lastMessage()).toMatchObject({ subject: "Reset your password" });
    expect(lastMessage().html).toContain(resetURL);
  });

  it("sends a reset-success email", async () => {
    await sendResetSuccessEmail("user@example.com");

    expect(lastMessage()).toMatchObject({
      subject: "Password Reset Successful",
      to: [{ email: "user@example.com" }],
    });
  });

  it("rejects when required fields are missing", async () => {
    await expect(sendVerificationEmail("", "123456")).rejects.toThrow(
      "Email is required",
    );
    await expect(
      sendVerificationEmail("user@example.com", ""),
    ).rejects.toThrow("Verification token is required");
    await expect(sendWelcomeEmail("user@example.com", "")).rejects.toThrow(
      "Name is required",
    );
    await expect(
      sendPasswordResetEmail("user@example.com", ""),
    ).rejects.toThrow("Reset URL is required");
    await expect(sendResetSuccessEmail("")).rejects.toThrow(
      "Email is required",
    );
  });
});
