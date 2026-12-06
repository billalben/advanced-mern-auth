import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "../errors/AppError";
import {
  readAuthCookie,
  verifyAuthToken,
  type AuthTokenPayload,
} from "../../modules/auth/auth.tokens";
import type { UserRepository } from "../../modules/auth/user.repository";

/**
 * Reads the JWT from the auth cookie (`AUTH_COOKIE_NAME`) and rejects it unless its `ver`
 * claim matches the user's current `tokenVersion`.
 */
export const createRequireAuth =
  (users: UserRepository): RequestHandler =>
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const token = readAuthCookie(req);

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
