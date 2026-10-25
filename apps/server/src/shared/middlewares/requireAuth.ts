import jwt from "jsonwebtoken";
import type { Request, Response, NextFunction } from "express";
import { AppError } from "../errors/AppError";
import { env } from "../../config/env";
import { User } from "../../modules/auth/models/user.model";

interface JwtPayload {
  userId: string;
  ver?: number;
}

export const requireAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = req.cookies?.token;

  if (!token) {
    throw AppError.unauthorized("Unauthorized - no token provided");
  }

  let decoded: JwtPayload;

  try {
    decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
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
