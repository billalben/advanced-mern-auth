import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "../errors/AppError";
import {
  verifyAuthToken,
  type AuthTokenPayload,
} from "../../modules/auth/auth.tokens";
import type { UserRepository } from "../../modules/auth/user.repository";

/**
 * Reads the JWT from the `token` cookie and rejects it unless its `ver`
 * claim matches the user's current `tokenVersion`.
 */
export const createRequireAuth =
  (users: UserRepository): RequestHandler =>
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const token = req.cookies?.token;

    if (!token) {
      throw AppError.unauthorized("Unauthorized - no token provided");
    }

    let decoded: AuthTokenPayload;

    try {
      decoded = verifyAuthToken(token);
    } catch {
      throw AppError.unauthorized("Unauthorized - invalid token");
    }

    if (!decoded?.userId) {
      throw AppError.unauthorized("Unauthorized - invalid token");
    }

    const user = await users.findById(decoded.userId);

    if (!user || decoded.ver !== user.tokenVersion) {
      throw AppError.unauthorized("Unauthorized - session expired");
    }

    req.userId = decoded.userId;
    next();
  };
