import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";
import type { Request, Response } from "express";
import { fail } from "../../http/response";

const MINUTE = 60_000;

const rateLimitHandler = (_req: Request, res: Response): void => {
  fail(res, 429, "Too many requests, please try again later.", {
    code: "RATE_LIMITED",
  });
};

interface LimiterOptions {
  windowMs: number;
  max: number;
  /** Defaults to the client IP (see `TRUST_PROXY`). */
  keyGenerator?: (req: Request, res: Response) => string;
  skip?: (req: Request, res: Response) => boolean;
}

/**
 * Each limiter has its own in-memory store, so routes never share a counter.
 * For several server instances, pass a shared store (e.g. `rate-limit-redis`).
 */
const createLimiter = ({
  windowMs,
  max,
  keyGenerator,
  skip,
}: LimiterOptions): RateLimitRequestHandler =>
  rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: rateLimitHandler,
    ...(keyGenerator ? { keyGenerator } : {}),
    ...(skip ? { skip } : {}),
  });

/** Normalized `body.email`, matching how the schemas normalize it. */
const bodyEmail = (req: Request): string | undefined => {
  const email = (req.body as { email?: unknown } | undefined)?.email;
  return typeof email === "string" && email.trim() !== ""
    ? email.trim().toLowerCase()
    : undefined;
};

/**
 * Limits attempts per target account regardless of the client IP, so a
 * distributed attack on one account is still throttled. Requests without an
 * email are left to validation (and the per-IP limiter).
 */
const createEmailLimiter = (windowMs: number, max: number) =>
  createLimiter({
    windowMs,
    max,
    keyGenerator: (req) => `email:${bodyEmail(req) ?? ""}`,
    skip: (req) => bodyEmail(req) === undefined,
  });

/** Every `/api` request, per IP. */
export const apiLimiter: RateLimitRequestHandler = createLimiter({
  windowMs: 15 * MINUTE,
  max: 100,
});

/**
 * Stricter limits for sensitive auth routes. Tune them here; each entry is
 * applied in `auth.routes.ts`. `*ByEmail` limiters run in addition to the
 * per-IP one for the same route.
 */
export const authLimiters = {
  signup: createLimiter({ windowMs: 60 * MINUTE, max: 5 }),
  login: createLimiter({ windowMs: 15 * MINUTE, max: 20 }),
  loginByEmail: createEmailLimiter(15 * MINUTE, 10),
  verifyEmail: createLimiter({ windowMs: 15 * MINUTE, max: 10 }),
  resendVerification: createLimiter({ windowMs: 15 * MINUTE, max: 5 }),
  resendVerificationByEmail: createEmailLimiter(15 * MINUTE, 3),
  forgotPassword: createLimiter({ windowMs: 15 * MINUTE, max: 5 }),
  forgotPasswordByEmail: createEmailLimiter(15 * MINUTE, 3),
  resetPassword: createLimiter({ windowMs: 15 * MINUTE, max: 10 }),
} satisfies Record<string, RateLimitRequestHandler>;
