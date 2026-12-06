import type { Request, Response, NextFunction } from "express";
import { AppError } from "../errors/AppError";
import {
  verifyAuthToken,
  type AuthTokenPayload,
} from "../../modules/auth/auth.tokens";
import { User } from "../../modules/auth/models/user.model";

export const requireAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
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

  const user = await User.findById(decoded.userId).select("tokenVersion");

  if (!user || decoded.ver !== (user.tokenVersion ?? 0)) {
    throw AppError.unauthorized("Unauthorized - session expired");
  }

  req.userId = decoded.userId;
  next();
};
