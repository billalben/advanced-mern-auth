import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { AppError } from "../../errors/AppError";
import { logger } from "../../../config/logger";
import { fail } from "../../http/response";
import { formatZodError } from "../../http/zodFormatter";

const DATABASE_CONNECTIVITY_ERRORS = new Set([
  "MongooseServerSelectionError",
  "MongoServerSelectionError",
  "MongoNetworkError",
  "MongoNetworkTimeoutError",
  "MongoNotConnectedError",
  "MongoTopologyClosedError",
]);

/** The database went away mid-request (or a buffered query timed out). */
const isDatabaseConnectivityError = (err: unknown): boolean => {
  if (!(err instanceof Error)) return false;
  return (
    DATABASE_CONNECTIVITY_ERRORS.has(err.name) ||
    /buffering timed out/i.test(err.message)
  );
};

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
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
    logger.warn({ err, reqId: req.id }, "Database unavailable during request");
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
