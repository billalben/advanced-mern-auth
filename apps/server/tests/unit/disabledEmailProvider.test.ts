import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "../../src/config/logger";
import { DisabledEmailProvider } from "../../src/modules/auth/email/disabled.provider";

const message = {
  to: [{ email: "user@example.com" }],
  subject: "Verify your email",
  html: "<style>p{}</style><p>Your code is <strong>123456</strong></p>",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("DisabledEmailProvider", () => {
  it("resolves without sending, so auth flows keep working", async () => {
    await expect(
      new DisabledEmailProvider(false).send(message),
    ).resolves.toBeUndefined();
  });

  it("logs the readable content when content logging is on (development)", async () => {
    const info = vi.spyOn(logger, "info");

    await new DisabledEmailProvider(true).send(message);

    const [fields] = info.mock.lastCall ?? [];
    expect(fields).toMatchObject({
      to: ["user@example.com"],
      subject: "Verify your email",
      body: "Your code is 123456",
    });
  });

  it("never logs the content when content logging is off (production)", async () => {
    const info = vi.spyOn(logger, "info");
    const warn = vi.spyOn(logger, "warn");

    await new DisabledEmailProvider(false).send(message);

    expect(info).not.toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("123456");
  });
});
