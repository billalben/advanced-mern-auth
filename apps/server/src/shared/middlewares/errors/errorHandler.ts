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
      return fail(
        res,
        err.statusCode,
        err.message,
        err.code !== undefined ? { code: err.code } : {},
      );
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
