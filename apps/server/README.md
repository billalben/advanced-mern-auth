# server

Express 5 API for the `advanced-mern-auth` project: Mongoose 8 models, zod
validation, tsup build (ESM, Node 22 target), pino logging, and Resend for
transactional email.

The server exposes a single auth feature module (`/api/v1/auth/*`). It is the only
process the client talks to.

## Prerequisites

- Node.js `>=20`.
- A reachable MongoDB instance (default URI `mongodb://127.0.0.1:27017`,
  database `authDB` — chosen by `mongoose.connect`). The server still starts
  without it: it retries a failed connection 3 times, 2 minutes apart, then
  gives up, and `/api/v1/auth/*` returns `503 DATABASE_UNAVAILABLE` while disconnected.
- A Resend account + API key + a verified sender address.

## Setup

```bash
# from the repo root
pnpm install

# in this directory
cp .env.example .env       # then fill in the values described below
pnpm dev                   # tsx watch src/server.ts on PORT (default 5011)
```

Other scripts (run from this directory or with `pnpm --filter server <script>`):

| Script | What it does |
| --- | --- |
| `pnpm dev` | `tsx watch src/server.ts` |
| `pnpm build` | `tsup` → `dist/` |
| `pnpm start` | `NODE_ENV=production node dist/server.js` |
| `pnpm typecheck` | `tsc --noEmit` (covers `src/` and `tests/`) |
| `pnpm test` | `vitest run` |
| `pnpm test:watch` | `vitest` |
| `pnpm test:coverage` | `vitest run --coverage` (report only) |

## Environment variables

Loaded by `dotenv` from `apps/server/.env` and validated by a zod schema in
`src/config/env.ts`. The server prints a pretty error and `process.exit(1)` on
any failure — there are no defaults for the security-sensitive keys.

| Var | Required | Default | Notes |
| --- | --- | --- | --- |
| `NODE_ENV` | **yes** | — | `development` / `production` / `test`. No default, so a production deploy can't silently run as development. |
| `PORT` | no | `5011` | Target of the client's Vite `/api` dev proxy (see `apps/client/vite.config.ts`). |
| `MONGODB_URI` | yes | — | e.g. `mongodb://127.0.0.1:27017` |
| `JWT_SECRET` | yes | — | At least 32 characters. Signs the access and refresh JWTs. |
| `TOKEN_HASH_SECRET` | no | derived from `JWT_SECRET` (HKDF) | 32+ characters. Key for hashing stored verification codes and reset tokens; set it to rotate `JWT_SECRET` without invalidating pending codes/links. |
| `CLIENT_URL` | yes | — | Used by CORS and to build password-reset links. |
| `TRUST_PROXY` | no | `false` | Express `trust proxy` setting (`false`, `1`, `true`, `loopback`, or an IP/CIDR). Set it to the real proxy hop count only when a proxy sits in front; otherwise clients can spoof their IP and bypass rate limits. |
| `PASSWORD_BREACH_CHECK` | no | `true` | Rejects new passwords found in public breaches (Have I Been Pwned range API: only the first 5 hex chars of the password's SHA-1 are sent). Fails open when the API is unreachable. Tests set it to `false`. |
| `REDIS_URL` | no | — | Shared rate-limit store (`rate-limit-redis` + `ioredis`) for several instances. Unset: each process counts in memory. |
| `EMAIL_PROVIDER` | no | `resend` | zod-restricted enum; currently only `resend`. |
| `RESEND_API_KEY` | no | — | Email is disabled if this or either `EMAIL_FROM_*` is missing. |
| `EMAIL_FROM_EMAIL` | no | — | Must be a verified Resend sender. |
| `EMAIL_FROM_NAME` | no | — | Display name on outgoing mail. |

## Architecture

```
src/
├── server.ts                # entry: start HTTP server, connect Mongo in the background, graceful shutdown
├── app.ts                   # Express app + middleware order + /api/v1 mount (API_V1)
├── config/
│   ├── env.schema.ts        # pure zod schema + parseEnv (testable)
│   ├── env.ts               # dotenv + startup validation (process.exit on failure)
│   └── logger.ts            # pino (pretty in dev, JSON in prod)
├── container.ts             # composition root: picks the DB adapter, mailer; builds services/controllers
├── infra/database/
│   ├── database.ts          # Database interface (start / isConnected / healthCheck / stop)
│   ├── mongo/               # connection.ts (connectWithRetry, 3 retries 2 min apart), user.model.ts, mongoUser.repository.ts
│   └── memory/              # in-memory Database + UserRepository (tests, reference adapter)
├── modules/auth/
│   ├── auth.routes.ts       # public route table
│   ├── auth.controllers.ts  # thin HTTP layer; sets/clears the session cookies
│   ├── auth.services.ts     # createAuthService({ users, mailer, clientUrl, passwordHasher, breachChecker })
│   ├── auth.mailer.ts       # AuthMailer interface + default impl over email/senders.ts
│   ├── user.entity.ts       # database-neutral User type
│   ├── user.repository.ts   # UserRepository port + EmailTakenError
│   ├── auth.tokens.ts       # verification code, access/refresh JWTs, cookie helpers
│   ├── auth.mappers.ts      # toPublicUser
│   ├── auth.constants.ts    # TTLs, cookie age, send policy
│   ├── auth.schemas.ts      # request schemas (field rules come from @repo/shared)
│   ├── auth.types.ts        # PublicUser / AuthResult
│   └── email/               # provider abstraction (Resend today)
└── shared/
    ├── async/fireAndForget.ts # background promise + error logging
    ├── crypto/              # passwordHasher (argon2id), breachedPasswords (HIBP), hashToken (HMAC)
    ├── errors/AppError.ts   # typed errors consumed by the global errorHandler
    ├── http/response.ts     # ok / created / fail
    └── middlewares/         # helmet, cors, mongoSanitize, rateLimiter, parsers, validate, requireAuth

tests/
├── setup.ts                 # test env before any src import
├── helpers/                 # memory Mongo lifecycle, repository drivers, fake mailer, email extractors
├── unit/                    # DB-free tests
└── integration/             # real in-memory Mongo + supertest; service + repository contract suites run per driver
```

### Swapping the database

The auth module only talks to `UserRepository` (`modules/auth/user.repository.ts`)
and `Database` (`infra/database/database.ts`). To use another database:

1. Add `infra/database/<driver>/` with a `Database` and a `UserRepository` implementation
   (see `memory/` for the smallest complete example).
2. Add it to `repositoryDrivers` in `tests/helpers/repositories.ts` and make
   `tests/integration/userRepository.contract.test.ts` and `auth.services.test.ts` pass.
3. Switch the `db` / `users` factories in `src/container.ts` and add its env vars to `config/env.schema.ts`.
4. Drop `mongoSanitize` from `app.ts` and the Mongo deps if you no longer use MongoDB.

### Middleware order

As wired in `app.ts`: `helmet` → `cors (CLIENT_URL, credentials: true)` →
`mongoSanitize` → JSON parser → cookie parser → `httpLogger` → `/health` + `/api/health` →
`apiLimiter` on `/api` → `requireDatabase` + auth router on `/api/v1/auth` → `notFoundHandler` →
`errorHandler`.

### Validation

Routes use the `validateAll(schema)` middleware, which validates
`body + params + query` against a single zod schema. Controllers read parsed
data via `getValidated<T>(req)` — they never touch `req.body` / `req.params`
directly. `resetPassword` is the only route that needs both `params` and
`body`; its schema reflects that.

### Auth flows

Implemented in `auth.services.ts`:

- **Signup** → reject breached passwords (`400 VALIDATION_ERROR` on `body.password`) → argon2id hash → create user (a duplicate-key race also maps to `409 EMAIL_TAKEN`) with a 6-digit verification code (1h TTL, stored as an HMAC hash) → fire-and-forget verification email. An unverified account older than `UNVERIFIED_ACCOUNT_TTL_MS` (7 days) no longer holds its email: signup replaces it, and `startUnverifiedCleanupJob` (`auth.jobs.ts`, started in `server.ts`) deletes such accounts hourly. `lastLogin` stays `null` until the first login (verifying counts).
- **Verify email** → takes `email` + `code`; atomically counts the attempt, locks after 5 wrong tries (`VERIFICATION_LOCKED`, cleared by resending) → compares the hashed code in constant time → mark `isVerified`, clear the token, return `{ user, token }` → controller sets the auth cookie → fire-and-forget welcome email.
- **Resend verification** → generic response for unknown/verified emails; for an unverified account issues a fresh code (resets the 5-attempt counter) at most once a minute and 5 times an hour, signup included (`VERIFICATION_CODE_SEND_POLICY`), otherwise `429 RESEND_LIMITED`. Enforced atomically by `UserRepository.issueVerificationCode`, so resending can't be used to get unlimited guesses.
- **Login** → verify the password with the injected `PasswordHasher` (against a dummy hash when the email is unknown, so timing doesn't reveal accounts; failures are `401 INVALID_CREDENTIALS`) → if the stored hash is legacy bcrypt or uses older argon2 parameters, rehash it (`UserRepository.replacePasswordHash`, best effort) → reject unverified accounts (`403 EMAIL_NOT_VERIFIED`) → sign JWT (`expiresIn: 1d`), return `{ user, token }` → controller sets the auth cookie → update `lastLogin`.
- **Refresh** (`POST /refresh`) → verify the refresh JWT from its cookie → load the user, require `isVerified` and a matching `tokenVersion` → issue a new access + refresh pair (the session start carries over). Any failure → `401 INVALID_REFRESH_TOKEN`, and both cookies are cleared.
- **Logout** → controller calls `clearSessionCookies(res)` (this device only; tokens are stateless, so a copied refresh token stays valid until it expires).
- **Logout all devices** (`POST /logout-all`, `requireAuth`-guarded) → bump `tokenVersion` (every issued access and refresh token stops working) → clear the cookies.
- **Forgot password** → the controller calls `requestPasswordReset`, which answers immediately with the same message for every email and runs the work in the background (so response time doesn't reveal registered emails) → generate a 32-byte single-use token (30min TTL), persist only its HMAC hash → fire-and-forget reset email containing `${CLIENT_URL}/reset-password/:token`.
- **Reset password** → look up by hashed token → reject breached passwords (the token stays usable) → argon2id hash the new password → bump `tokenVersion` (invalidates existing JWTs) → clear token → fire-and-forget success email.
- **checkAuth** (`requireAuth`-guarded) → return the current `PublicUser`.

The Mongo schema is in `infra/database/mongo/user.model.ts`; the service only
sees the `User` entity. Public user shape is normalized via `toPublicUser` in
`auth.mappers.ts` — never return a `User` directly.

### JWT / cookies

- Sessions are **stateless**: two JWTs, nothing stored server-side. Signing/verification and the cookie helpers live in `auth.tokens.ts`; both are HS256 only with `iss` checked.
- **Access token** — payload `{ userId, ver }`, audience `JWT_AUDIENCE`, 15 minutes (`ACCESS_TOKEN_TTL_MS`). Cookie: httpOnly, `sameSite: "strict"`, `path: "/"`; `__Host-token` + `Secure` in production, `token` elsewhere (plain HTTP can't use the `__Host-` prefix).
- **Refresh token** — payload `{ userId, ver, sst }` (`sst` = session start), audience `JWT_AUDIENCE:refresh` so neither token kind is accepted as the other. Each refresh issues a new one valid for 7 days (`REFRESH_TOKEN_TTL_MS`, so idle sessions end), never past 30 days after login (`SESSION_MAX_AGE_MS`). Cookie: httpOnly, `sameSite: "strict"`, `path: /api/v1/auth` (`AUTH_BASE_PATH`) so it reaches only the auth routes; `__Secure-refresh` in production (`__Host-` would force `path: /`), `refresh` elsewhere.
- `setSessionCookies` / `clearSessionCookies` set and clear both with matching attributes.
- **Trade-off:** without stored sessions, one device can't be revoked on its own. `tokenVersion` (logout-all, password reset) ends every session at once. To revoke single devices, add a session table and store a hash of each refresh token.
- `requireAuth` reads the access cookie only (`readAuthCookie`) — there is no `Authorization` header support. Every rejection is `401 UNAUTHENTICATED`, which the client answers with one `/refresh` and a retry. It calls `verifyAuthToken` and rejects the token when `ver` does not match `User.tokenVersion`; password resets and logout-all increment that version, so previously issued JWTs stop working immediately.

### Health & request IDs

- `GET /health` and `GET /api/health` (both registered before `apiLimiter`, so not rate limited; the client polls `/api/health` through the Vite proxy) ping MongoDB (result cached for 2 s, so polling can't hammer the database) and return
  `200 { status: "ok", db: "connected" }` or `503` when the database is
  unavailable.
- `pino-http` assigns every request an ID: it reuses a valid `x-request-id`
  header or generates a UUID, echoes it in the response header, and includes it
  in request logs. Unhandled-error logs also carry `reqId`.

### Email

Provider-abstracted in `modules/auth/email/`. `provider.ts` switches on
`env.EMAIL_PROVIDER`. To add another provider, implement `EmailProvider` in
that folder and extend the `EMAIL_PROVIDER` zod enum in `config/env.ts` plus
the switch in `provider.ts`.

If email isn't configured, the server logs a warning at startup and uses
`DisabledEmailProvider`: nothing is sent, and outside production each
message (including codes and reset links) is logged instead.

All sends are fire-and-forget via `fireAndForget(...)`
(`shared/async/fireAndForget.ts`). Failures are logged, never thrown — request
paths do not depend on email delivery succeeding.

### Security

- `helmet` for default security headers.
- CORS pinned to `CLIENT_URL` with `credentials: true` (required for the cookie).
- `mongo-sanitize` strips `$`-prefixed keys from `req.body` / `req.params` / `req.query`.
- `apiLimiter` (`express-rate-limit`): 100 requests / 15 minutes on `/api`.
- `authLimiters` (one counter per route, tune in `rateLimiter.ts`): per IP — signup 5/hour, login 20, verify-email 10, resend-verification 5, forgot-password 5, reset-password 10, refresh 60 (per 15 min); per target email (any IP) — login 10, resend-verification 3, forgot-password 3 (per 15 min). Stores are in-memory unless `REDIS_URL` is set (`rateLimitStore.ts`; each limiter gets its own key prefix). With Redis, a Redis outage lets requests through (`passOnStoreError`) rather than failing every call.
- Rate limits key on the client IP, which is only trustworthy when `TRUST_PROXY` matches the real number of proxies (default `false`).
- Passwords are hashed with argon2id (`@node-rs/argon2`, native and async, OWASP parameters) behind the `PasswordHasher` interface (`shared/crypto/passwordHasher.ts`), so bcrypt's CPU cost no longer blocks the event loop.
- Account enumeration: login uses a dummy hash for unknown emails, and forgot-password responds before doing any work. Two accepted UX trade-offs remain: signup answers `409 EMAIL_TAKEN`, and resend answers `429 RESEND_LIMITED` only for real unverified accounts. Both routes are rate limited per IP and per email. If you need full non-enumeration, make signup always answer "check your email" and email the existing owner instead.
- Zod schemas (from `@repo/shared`) cap every input (name 100 chars, email 254, password 128 bytes, reset token = 43-char base64url); JSON bodies are capped at 10kb. Malformed JSON → `400 INVALID_JSON`, oversized body → `413 PAYLOAD_TOO_LARGE`.
- Logs never contain the auth cookie, `set-cookie`, `authorization`, or the reset token in `/reset-password/:token` (`LOG_REDACT_PATHS` in `config/logger.ts`, URL masking in `httpLogger.ts`).
- Access and refresh JWTs in httpOnly cookies only.
- Reset and verification tokens are stored as HMAC-SHA256 hashes, never plaintext.
- **CSRF / same-site deployment:** state-changing requests are protected by the `sameSite: "strict"` auth cookie, which means the client and API must be deployed on the same site. If they ever live on different sites, do not relax the cookie alone — add a double-submit CSRF token (a non-httpOnly cookie plus a matching `x-csrf-token` header validated on state-changing routes).

### Testing

Tests live in `tests/` (outside `src/`) and run with Vitest:

- `tests/unit/` — pure functions and middleware: schemas, token/cookie helpers, env parsing, error mapping, email message building.
- `tests/integration/` — services and HTTP routes against an ephemeral MongoDB (`mongodb-memory-server`). Only the email provider and, for HTTP tests, the rate limiter are faked.
- `tests/helpers/` — Mongo lifecycle, fake Express `Response`, email-code extraction.

Principles: assert observable behavior (return values, DB state, HTTP envelopes, cookie flags), not Mongoose query arguments or exact tokens. Expiry is arranged by writing past dates to the DB, not by sleeping. The DB is reset between tests. Coverage is reported but not gated.

`MONGOMS_VERSION=8.2.6` is pinned in `tests/setup.ts` to reuse the cached binary; the first run may download it.

## Where to look

- Routes → [`src/modules/auth/auth.routes.ts`](./src/modules/auth/auth.routes.ts)
- Controllers → [`src/modules/auth/auth.controllers.ts`](./src/modules/auth/auth.controllers.ts)
- Services → [`src/modules/auth/auth.services.ts`](./src/modules/auth/auth.services.ts)
- Tokens / cookies → [`src/modules/auth/auth.tokens.ts`](./src/modules/auth/auth.tokens.ts)
- Public user mapper → [`src/modules/auth/auth.mappers.ts`](./src/modules/auth/auth.mappers.ts)
- Schemas → [`src/modules/auth/auth.schemas.ts`](./src/modules/auth/auth.schemas.ts) (field rules in [`packages/shared/src/auth.ts`](../../packages/shared/src/auth.ts))
- Composition root → [`src/container.ts`](./src/container.ts)
- User repository port → [`src/modules/auth/user.repository.ts`](./src/modules/auth/user.repository.ts)
- Mongo adapter → [`src/infra/database/mongo/`](./src/infra/database/mongo/)
- Email provider → [`src/modules/auth/email/provider.ts`](./src/modules/auth/email/provider.ts)
- Tests → [`tests/`](./tests/)
