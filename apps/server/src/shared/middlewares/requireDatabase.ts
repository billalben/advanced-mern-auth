import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Database } from "../../infra/database/database";
import { AppError } from "../errors/AppError";

/**
 * Fails fast with 503 while the database is unreachable, instead of letting
 * the driver buffer the query and time out with a 500 several seconds later.
 */
export const createRequireDatabase =
  (db: Database): RequestHandler =>
  (_req: Request, _res: Response, next: NextFunction): void => {
    if (!db.isConnected()) {
      throw AppError.serviceUnavailable(
        "Service temporarily unavailable. Please try again shortly.",
        "DATABASE_UNAVAILABLE",
      );
    }
    next();
  };
