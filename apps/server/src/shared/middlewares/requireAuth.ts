import type { NextFunction, Request, RequestHandler, Response } from "express";
import { AppError } from "../errors/AppError";
import {
  readAuthCookie,
  verifyAuthToken,
  type AuthTokenPayload,
} from "../../modules/auth/auth.tokens";
import type { UserRepository } from "../../modules/auth/user.repository";

// Every rejection here carries this code; the client answers it by calling
// `/refresh` once and retrying the request.
const UNAUTHENTICATED = "UNAUTHENTICATED";

/**
 * Reads the JWT from the auth cookie (`AUTH_COOKIE_NAME`) and rejects it unless its `ver`
 * claim matches the user's current `tokenVersion`.
 */
export const createRequireAuth =
  (users: UserRepository): RequestHandler =>
  async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    const token = readAuthCookie(req);

    if (!token) {
      throw AppError.unauthorized("Unauthorized - no token provided", UNAUTHENTICATED);
    }

    let decoded: AuthTokenPayload;

    try {
      decoded = verifyAuthToken(token);
    } catch {
      throw AppError.unauthorized("Unauthorized - invalid token", UNAUTHENTICATED);
    }

    if (!decoded?.userId) {
      throw AppError.unauthorized("Unauthorized - invalid token", UNAUTHENTICATED);
    }

    const user = await users.findById(decoded.userId);

    if (!user || decoded.ver !== user.tokenVersion) {
      throw AppError.unauthorized("Unauthorized - session expired", UNAUTHENTICATED);
    }

    req.userId = decoded.userId;
    next();
  };
