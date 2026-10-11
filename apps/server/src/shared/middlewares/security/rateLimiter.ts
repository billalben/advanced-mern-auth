import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";
import type { Request, Response } from "express";
import { fail } from "../../http/response";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS = 100;

const STRICT_WINDOW_MS = 15 * 60 * 1000;
const STRICT_MAX_REQUESTS = 10;

const rateLimitHandler = (_req: Request, res: Response): void => {
  fail(res, 429, "Too many requests, please try again later.", {
    code: "RATE_LIMITED",
  });
};

export const apiLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: WINDOW_MS,
  max: MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});

export const authLimiter: RateLimitRequestHandler = rateLimit({
  windowMs: STRICT_WINDOW_MS,
  max: STRICT_MAX_REQUESTS,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler,
});
