import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../../errors/AppError";
import { logger } from "../../../config/logger";
import { fail } from "../../http/response";
import { formatZodError } from "../../http/zodFormatter";

export interface ErrorHandlerOptions {
  /**
   * Recognizes driver errors meaning "the database went away mid-request";
   * those map to 503 DATABASE_UNAVAILABLE. Usually `Database.isConnectivityError`.
   */
  isDatabaseConnectivityError?: (error: unknown) => boolean;
}

interface HttpLikeError {
  status?: unknown;
  statusCode?: unknown;
  type?: unknown;
}

/** Client errors raised by Express/body-parser (bad JSON, body too large...). */
const getClientErrorStatus = (err: unknown): number | undefined => {
  if (typeof err !== "object" || err === null) return undefined;
  const { status, statusCode } = err as HttpLikeError;
  const value = typeof status === "number" ? status : statusCode;
  return typeof value === "number" && value >= 400 && value < 500
    ? value
    : undefined;
};

const CLIENT_ERRORS: Record<string, { message: string; code: string }> = {
  "entity.parse.failed": { message: "Malformed JSON body", code: "INVALID_JSON" },
  "entity.too.large": { message: "Request body too large", code: "PAYLOAD_TOO_LARGE" },
  "encoding.unsupported": { message: "Unsupported body encoding", code: "UNSUPPORTED_ENCODING" },
};

export const createErrorHandler = ({
  isDatabaseConnectivityError = () => false,
}: ErrorHandlerOptions = {}): ErrorRequestHandler => {
  return (err, req, res, _next) => {
    if (err instanceof ZodError) {
      return fail(res, 400, "Validation failed", {
        code: "VALIDATION_ERROR",
        data: { fields: formatZodError(err) },
      });
    }

    if (err instanceof AppError) {
      return fail(res, err.statusCode, err.message, {
        ...(err.code !== undefined ? { code: err.code } : {}),
        ...(err.fields !== undefined ? { data: { fields: err.fields } } : {}),
      });
    }

    const clientStatus = getClientErrorStatus(err);
    if (clientStatus !== undefined) {
      const type = (err as HttpLikeError).type;
      const known = typeof type === "string" ? CLIENT_ERRORS[type] : undefined;
      return fail(res, clientStatus, known?.message ?? "Bad request", {
        code: known?.code ?? "BAD_REQUEST",
      });
    }

    if (isDatabaseConnectivityError(err)) {
      logger.warn(
        { err, reqId: req.id },
        "Database unavailable during request",
      );
      return fail(
        res,
        503,
        "Service temporarily unavailable. Please try again shortly.",
        { code: "DATABASE_UNAVAILABLE" },
      );
    }

    logger.error({ err, reqId: req.id }, "Unhandled error");
    return fail(res, 500, "Internal server error");
  };
};

/** Handler without database-specific error mapping. */
export const errorHandler: ErrorRequestHandler = createErrorHandler();
