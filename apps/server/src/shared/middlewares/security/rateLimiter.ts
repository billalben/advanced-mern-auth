import rateLimit, { type RateLimitRequestHandler } from "express-rate-limit";
import type { Request, Response } from "express";
import { fail } from "../../http/response";
import {
  createRateLimitStore,
  usesSharedRateLimitStore,
} from "./rateLimitStore";

const MINUTE = 60_000;

const rateLimitHandler = (_req: Request, res: Response): void => {
  fail(res, 429, "Too many requests, please try again later.", {
    code: "RATE_LIMITED",
  });
};

interface LimiterOptions {
  /** Unique per limiter: namespaces its counters in a shared store. */
  name: string;
  windowMs: number;
  max: number;
  /** Defaults to the client IP (see `TRUST_PROXY`). */
  keyGenerator?: (req: Request, res: Response) => string;
  skip?: (req: Request, res: Response) => boolean;
}

/**
 * Each limiter has its own store, so routes never share a counter. Counters
 * are kept in memory, or in Redis when `REDIS_URL` is set (several instances).
 */
const createLimiter = ({
  name,
  windowMs,
  max,
  keyGenerator,
  skip,
}: LimiterOptions): RateLimitRequestHandler => {
  const store = createRateLimitStore(name);
  return rateLimit({
    windowMs,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: rateLimitHandler,
    ...(keyGenerator ? { keyGenerator } : {}),
    ...(skip ? { skip } : {}),
    ...(store ? { store } : {}),
    // If Redis is unreachable, let requests through rather than failing every
    // API call; the error is logged by the store client.
    passOnStoreError: usesSharedRateLimitStore(),
  });
};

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
const createEmailLimiter = (name: string, windowMs: number, max: number) =>
  createLimiter({
    name,
    windowMs,
    max,
    keyGenerator: (req) => `email:${bodyEmail(req) ?? ""}`,
    skip: (req) => bodyEmail(req) === undefined,
  });

/** Every `/api` request, per IP. */
export const apiLimiter: RateLimitRequestHandler = createLimiter({
  name: "api",
  windowMs: 15 * MINUTE,
  max: 100,
});

/**
 * Stricter limits for sensitive auth routes. Tune them here; each entry is
 * applied in `auth.routes.ts`. `*ByEmail` limiters run in addition to the
 * per-IP one for the same route.
 */
export const authLimiters = {
  signup: createLimiter({ name: "signup", windowMs: 60 * MINUTE, max: 5 }),
  login: createLimiter({ name: "login", windowMs: 15 * MINUTE, max: 20 }),
  loginByEmail: createEmailLimiter("login-email", 15 * MINUTE, 10),
  verifyEmail: createLimiter({ name: "verify-email", windowMs: 15 * MINUTE, max: 10 }),
  resendVerification: createLimiter({ name: "resend", windowMs: 15 * MINUTE, max: 5 }),
  resendVerificationByEmail: createEmailLimiter("resend-email", 15 * MINUTE, 3),
  forgotPassword: createLimiter({ name: "forgot", windowMs: 15 * MINUTE, max: 5 }),
  forgotPasswordByEmail: createEmailLimiter("forgot-email", 15 * MINUTE, 3),
  // Clients refresh about every 15 minutes per open tab; generous for shared IPs.
  refresh: createLimiter({ name: "refresh", windowMs: 15 * MINUTE, max: 60 }),
  resetPassword: createLimiter({ name: "reset", windowMs: 15 * MINUTE, max: 10 }),
} satisfies Record<string, RateLimitRequestHandler>;
