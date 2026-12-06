import pino, { type LoggerOptions } from "pino";
import { env } from "./env";

/**
 * Paths never written to logs. The auth JWT travels in the `cookie` /
 * `set-cookie` headers; `authorization` is redacted in case a client sends one.
 */
export const LOG_REDACT_PATHS = [
  "req.headers.cookie",
  "req.headers.authorization",
  'res.headers["set-cookie"]',
];

const baseConfig: LoggerOptions = {
  level:
    env.NODE_ENV === "test"
      ? "silent"
      : env.NODE_ENV === "production"
        ? "info"
        : "debug",
  redact: { paths: LOG_REDACT_PATHS, censor: "[REDACTED]" },
};

export const logger = pino(
  env.NODE_ENV === "development"
    ? {
        ...baseConfig,
        transport: {
          target: "pino-pretty",
          options: { colorize: true, translateTime: "HH:MM:ss.l" },
        },
      }
    : baseConfig,
);
