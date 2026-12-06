import { randomUUID } from "node:crypto";
import type { Logger } from "pino";
import { pinoHttp } from "pino-http";
import { logger } from "../../../config/logger";

const REQUEST_ID_HEADER = "x-request-id";
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/;

// Path segments that follow these are secrets (e.g. the reset token in
// `/api/v1/auth/reset-password/:token`) and must not reach the logs.
const SECRET_PATH_SEGMENT = /(\/reset-password\/)[^/?#]+/g;

export const maskSensitiveUrl = (url: string): string =>
  url.replace(SECRET_PATH_SEGMENT, "$1[REDACTED]");

const getIncomingRequestId = (
  value: string | string[] | undefined,
): string | undefined => {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate) return undefined;

  const trimmed = candidate.trim();
  return REQUEST_ID_PATTERN.test(trimmed) ? trimmed : undefined;
};

interface SerializedRequest {
  url?: string;
  params?: Record<string, unknown>;
  [key: string]: unknown;
}

/**
 * Header redaction is configured on the base logger (`LOG_REDACT_PATHS`);
 * this masks secrets that appear in the URL and route params.
 */
export const createHttpLogger = (baseLogger: Logger) =>
  pinoHttp({
    logger: baseLogger,
    genReqId: (req, res) => {
      const id =
        getIncomingRequestId(req.headers[REQUEST_ID_HEADER]) ?? randomUUID();
      res.setHeader(REQUEST_ID_HEADER, id);
      return id;
    },
    serializers: {
      req: (req: SerializedRequest) => {
        const { token: _token, ...params } = req.params ?? {};
        return {
          ...req,
          ...(req.url !== undefined ? { url: maskSensitiveUrl(req.url) } : {}),
          ...(req.params !== undefined ? { params } : {}),
        };
      },
    },
  });

export const httpLogger = createHttpLogger(logger);
