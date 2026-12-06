import express from "express";
import pino from "pino";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { LOG_REDACT_PATHS } from "../../src/config/logger";
import {
  createHttpLogger,
  maskSensitiveUrl,
} from "../../src/shared/middlewares/logging/httpLogger";

const RESET_TOKEN = "A".repeat(42) + "_";
const JWT = "eyJhbGciOiJIUzI1NiJ9.secret-payload.signature";

const captureLogs = () => {
  const lines: string[] = [];
  const logger = pino(
    { redact: { paths: LOG_REDACT_PATHS, censor: "[REDACTED]" } },
    { write: (line: string) => void lines.push(line) },
  );
  return { logger, lines };
};

describe("maskSensitiveUrl", () => {
  it("masks the reset token and keeps the rest of the URL", () => {
    expect(maskSensitiveUrl(`/api/v1/auth/reset-password/${RESET_TOKEN}?x=1`)).toBe(
      "/api/v1/auth/reset-password/[REDACTED]?x=1",
    );
    expect(maskSensitiveUrl("/api/v1/auth/login")).toBe("/api/v1/auth/login");
  });
});

describe("httpLogger", () => {
  it("never writes the auth cookie, set-cookie, or reset token to the logs", async () => {
    const { logger, lines } = captureLogs();
    const app = express();
    app.use(createHttpLogger(logger));
    app.post("/api/v1/auth/reset-password/:token", (_req, res) => {
      res.cookie("token", JWT).json({ ok: true });
    });

    await request(app)
      .post(`/api/v1/auth/reset-password/${RESET_TOKEN}`)
      .set("Cookie", `token=${JWT}`)
      .set("Authorization", `Bearer ${JWT}`)
      .expect(200);

    const output = lines.join("\n");
    expect(output).toContain("request completed");
    expect(output).toContain("/api/v1/auth/reset-password/[REDACTED]");
    expect(output).not.toContain(RESET_TOKEN);
    expect(output).not.toContain(JWT);
  });
});
