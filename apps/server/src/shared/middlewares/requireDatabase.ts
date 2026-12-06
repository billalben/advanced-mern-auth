import type { NextFunction, Request, Response } from "express";
import { isDatabaseConnected } from "../../config/database";
import { AppError } from "../errors/AppError";

/**
 * Fails fast with 503 while MongoDB is unreachable, instead of letting
 * Mongoose buffer the query and time out with a 500 several seconds later.
 */
export const requireDatabase = (
  _req: Request,
  _res: Response,
  next: NextFunction,
): void => {
  if (!isDatabaseConnected()) {
    throw AppError.serviceUnavailable(
      "Service temporarily unavailable. Please try again shortly.",
      "DATABASE_UNAVAILABLE",
    );
  }
  next();
};
