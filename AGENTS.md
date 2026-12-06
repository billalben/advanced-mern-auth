# AGENTS.md

Compact guide for agents working in this repo. Keep edits minimal and high-signal.

## Layout

pnpm workspace. Two apps under `apps/` and one shared package under `packages/`.

- `apps/client` — React 19 + Vite 8 + TS 6 (prerelease) + Tailwind 4 + TanStack Query + react-router-dom v7 + axios + motion (`motion/react`, formerly framer-motion). Lint via oxlint.
- `apps/server` — Express 5 + Mongoose 8 + tsup (ESM, node22) + zod + pino + Resend. Dev via `tsx watch`.
- `packages/shared` (`@repo/shared`, `workspace:*` in both apps) — zod field/body schemas, input limits, and request/user types. Shipped as TypeScript source (no build): tsup bundles it via `noExternal`, Vite and tsx compile it directly. It must satisfy both apps' tsconfigs (type-only imports, no enums, `exactOptionalPropertyTypes`). Typecheck alone with `pnpm --filter @repo/shared typecheck`.

No formatter, no CI, no pre-commit, no root `lint`/`test`/`format` scripts. Server tests live in `apps/server/tests/` and run with Vitest.

## Commands (run from repo root)

```bash
# server
pnpm dev:server          # tsx watch src/server.ts (port 5011 by default)
pnpm build:server        # tsup -> apps/server/dist
pnpm start:server        # NODE_ENV=production node dist/server.js
pnpm typecheck:server    # tsc --noEmit (covers src + tests)

# server tests
pnpm --filter server test            # vitest run
pnpm --filter server test:watch      # vitest watch
pnpm --filter server test:coverage   # coverage report (no gate)

# client
pnpm dev:client          # vite (http://localhost:5173)
pnpm build:client        # tsc -b && vite build

# lint (client only — server has no lint)
pnpm --filter client lint
```

Package manager: `pnpm@9.15.0` (pinned via `packageManager`). Node `>=20`. Don't use npm/yarn — `.npmrc` sets pnpm-only behavior (`auto-install-peers`, public-hoist for `@types/react*`).

## Testing

- Runner: Vitest (`apps/server/vitest.config.ts`). Tests live in `apps/server/tests/{unit,integration,helpers}` — keep them out of `src/`.
- `unit/` is DB-free. `integration/` uses a real ephemeral MongoDB (`mongodb-memory-server`) and fakes only the email provider and, in HTTP tests, the rate limiter.
- Test behavior, not implementation: assert return values, DB state, HTTP responses, and cookies. Don't assert Mongoose query arguments, exact JWTs/hashes/timestamps, or snapshot HTML.
- `MONGOMS_VERSION=8.2.6` is pinned in `tests/setup.ts` to reuse the cached binary. The first run may download it.
- Coverage is reported via `test:coverage` but not gated.

## Server runtime requirements

- `apps/server/.env` is required; see `apps/server/.env.example`. `src/config/env.ts` validates with zod and `process.exit(1)` on any failure. No defaults for the security-sensitive keys.
- Required: `NODE_ENV` (no default), `MONGODB_URI`, `JWT_SECRET` (min 32 chars), `CLIENT_URL`. Optional: `TOKEN_HASH_SECRET` (key for stored token hashes; HKDF-derived from `JWT_SECRET` when unset), `RESEND_API_KEY`, `EMAIL_FROM_EMAIL`, `EMAIL_FROM_NAME` (blank counts as missing; a malformed `EMAIL_FROM_EMAIL` still fails). `EMAIL_PROVIDER` is zod-restricted to `"resend"`.
- The server starts even if MongoDB is unreachable: `connectWithRetry` (`infra/database/mongo/connection.ts`) retries a failed first attempt 3 times, 2 minutes apart, then gives up (restart to try again); `requireDatabase` makes `/api/v1/auth/*` answer `503 DATABASE_UNAVAILABLE` while disconnected. After a successful first connection, the MongoDB driver handles reconnects itself. Connection errors mid-request also map to that 503 in `errorHandler`. Mongoose connects with `dbName` from `MONGODB_DB_NAME` (default `authDB`). No docker-compose or local-db script is provided — start your own mongod.
- Email is sent fire-and-forget via `fireAndForget(...)` (`shared/async/fireAndForget.ts`) in `auth.services.ts`, through the injected `AuthMailer` (`auth.mailer.ts`); tests pass `createFakeMailer()` (`tests/helpers/mailer.ts`) via `createContainer({ mailer })` instead of mocking modules. Failures are logged, not thrown. Don't `await` them in service code. If any email setting is missing, `resolveEmailConfig` (`email/config.ts`) disables email and `provider.ts` uses `DisabledEmailProvider`: nothing is sent, and outside production the message (code/reset link) is logged instead.
- Sessions are two stateless JWTs (HS256, `iss` checked) in httpOnly, `sameSite: "strict"` cookies — nothing is stored server-side:
  - Access: 15 min (`ACCESS_TOKEN_TTL_MS`), cookie `AUTH_COOKIE_NAME` (`__Host-token` + `Secure` in production, `token` otherwise), `path: "/"`.
  - Refresh: 7 days sliding (`REFRESH_TOKEN_TTL_MS`), capped at 30 days from login via the `sst` claim (`SESSION_MAX_AGE_MS`), separate audience so it can't be used as an access token. Cookie `REFRESH_COOKIE_NAME` (`__Secure-refresh` / `refresh`), `path: AUTH_BASE_PATH` (`/api/v1/auth`, from `config/routes.ts`) so the rest of the API never receives it.
  - Set/clear both with `setSessionCookies`/`clearSessionCookies` from `auth.tokens.ts`, never literal names. `POST /refresh` issues a new pair; any failure is `401 INVALID_REFRESH_TOKEN` and clears both cookies.
  - `requireAuth` reads only the access cookie (no `Authorization` header), rejects a token whose `ver` claim doesn't match `User.tokenVersion`, and answers every failure with `401 UNAUTHENTICATED` — the client's cue to refresh.
  - Revocation is only via `tokenVersion` (bumped on password reset and `POST /logout-all`), which ends every session of the user. `/logout` just clears this device's cookies; a copied refresh token stays valid until it expires. That is the accepted trade-off of the stateless design — don't add a session table without asking.

## Client runtime wiring

- API base URL is `/api/v1/auth` in `apps/client/src/lib/api/client.ts` for every mode. The Vite dev server proxies `/api` to `http://localhost:5011` (`apps/client/vite.config.ts`); change that target if the server `PORT` changes.
- There is no production reverse proxy in the repo. In production, you must serve `/api/*` from the server (or add a proxy in front of the client).
- The axios response interceptor (`lib/api/client.ts`) answers `401 UNAUTHENTICATED` by calling `POST /refresh` once (a single shared call when several requests fail together) and replaying the request, so access-token expiry is invisible to pages. If the refresh fails, or for any other `401`, it clears the React Query auth cache (`queryKeys.auth.me`), so route guards drop the session.
- Backend availability: `useBackendStatus` (`features/health/`) polls `/api/health` (every 10 s while down, 60 s while up). `BackendStatusBanner` shows an automatic-retry countdown and re-checks auth on recovery. Pages disable action buttons while `isDown`. `isBackendUnavailableError` (`lib/api/health.api.ts`) treats no response, 502/503/504 (including the server's `DATABASE_UNAVAILABLE`), and the Vite proxy's bare 500 as "server down"; the interceptor uses it to trigger an immediate health re-check, and `useCheckAuthQuery` skips retries for it.
- All auth state goes through React Query: `useCheckAuthQuery` (key `["auth","me"]`, 5 min staleTime) is the single source of truth. `useAuth` in `features/auth/useAuth.ts` derives `isAuthenticated`/`isVerified` from it. Mutations in `features/auth/mutations.ts` write into that cache.
- Route guard logic lives in `App.tsx`: `ProtectedRoute` requires `isAuthenticated && isVerified`; `RedirectAuthenticatedUser` bounces verified users away from auth pages; `AuthGate` shows a spinner while `useAuth().isLoading`.

## Conventions that bite

- Client `tsconfig.app.json` has `verbatimModuleSyntax: true` + `erasableSyntaxOnly: true` → use `import type { ... }` for type-only imports, no `enum`, no namespaces, no `const enum`. The client `tsc -b` is part of `pnpm build:client`.
- Client TS version is `~6.0.2` (prerelease). If an agent's editor flags a missing TS, don't downgrade — install the pinned version.
- Server `tsconfig.json` has `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` on. Use `?? undefined` carefully and handle array index access as `T | undefined`.
- Server uses ESM (`"type": "module"`); `tsup` keeps `.js` extensions on output. Don't add CommonJS `require()`s.
- Validation pattern on the server: routes use `validateAll(schema)` (validates `body`+`params`+`query` together) and `getValidated<T>(req)` in controllers. `resetPassword` is the only route that needs both `params` and `body` — its schema reflects that.
- Response shape: `{ success: true|false, message?, data? }` via `shared/http/response.ts`. Errors go through `AppError` (`shared/errors/AppError.ts`) and the global `errorHandler`.
- Email is provider-abstracted in `modules/auth/email/`. Providers own the sender address (`ResendProvider(apiKey, from)`); senders only pass `to`/`subject`/`html`. Add new providers by implementing `EmailProvider` and switching on `config.provider` in `provider.ts`. The zod enum currently only allows `resend` — extend it too.
- Database access goes through ports: services use `UserRepository` (`modules/auth/user.repository.ts`, entity in `user.entity.ts`); lifecycle/health use `Database` (`infra/database/database.ts`). Only `infra/database/<driver>/` may import Mongoose. `src/container.ts` is the composition root — it picks the adapter and builds `createAuthService`/`createAuthController`/`createAuthRouter`/`createRequireAuth`/`createRequireDatabase`; `createApp(container)` takes it. New DB adapter: implement both ports, add it to `tests/helpers/repositories.ts`, pass the contract + service suites, switch it in `container.ts`. Repository methods are use-case steps that must be atomic (attempt counter, single-use reset token). Public user shape is normalized via `toPublicUser` in `auth.mappers.ts` — use that, don't return a `User` directly. `login`/`verifyEmail` return `{ user, token }`; controllers set the cookie via `auth.tokens.ts`. Reset/verification tokens are stored only as HMAC-SHA256 hashes; unverified users cannot log in (`EMAIL_NOT_VERIFIED`). `verify-email` requires `{ email, code }` and locks after `MAX_VERIFICATION_ATTEMPTS` wrong tries (reset by resending, which is itself capped by `VERIFICATION_CODE_SEND_POLICY` → `429 RESEND_LIMITED`). The service takes an optional `now` clock — use it in tests instead of fake timers. Login failures are `401 INVALID_CREDENTIALS`.
- Rate limits: `authLimiters` in `shared/middlewares/security/rateLimiter.ts` has one limiter per route (each its own store) plus `*ByEmail` limiters keyed on the normalized `body.email`. Give every new sensitive route its own entry; never reuse one limiter across routes. HTTP tests mock the module (`authLimiters` via a Proxy of pass-throughs); `tests/integration/rateLimit.http.test.ts` exercises the real ones on the in-memory adapter. `TRUST_PROXY` defaults to `false` — don't change that default.
- Logging: never log cookies, tokens, reset links, or email addresses (log `userId`). Header redaction is `LOG_REDACT_PATHS` (`config/logger.ts`); URL/param masking for `/reset-password/:token` is in `httpLogger.ts` — extend both when adding a route with a secret in the path.
- Schemas: field rules and limits live in `packages/shared/src/auth.ts`; server `auth.schemas.ts` only wraps them as `{ body, params }`. Every string input needs an explicit max. Rules that need I/O (breached-password check) live in the service and throw `AppError.validation([{ path: "body.password", message }])`, which has the same response shape as zod errors.
- Passwords: hash/verify only through the injected `PasswordHasher` (`shared/crypto/passwordHasher.ts`, argon2id; still verifies legacy bcrypt and rehashes on login). New passwords go through `BreachedPasswordChecker` (`shared/crypto/breachedPasswords.ts`, HIBP, fail-open; off via `PASSWORD_BREACH_CHECK=false`, which tests set). Both are `createContainer` overrides.
- Routes: `app.use("/api", apiLimiter)` then `app.use(`${API_V1}/auth`, authRouter)` in `src/app.ts` (`API_V1 = "/api/v1"`; health stays at `/api/health`), so the public surface is `/api/v1/auth/{signup,login,logout,logout-all,verify-email,resend-verification,forgot-password,reset-password/:token,refresh,check-auth}`.
- Both apps have their own `.env`/`.env.example`. `apps/server/.env` is gitignored; `apps/client/.env` is currently empty and unused.

## Common pitfalls

- Don't add a root `test`/`lint`/`format` script — keep per-app. If you add tooling, mirror the existing per-package structure.
- Don't `await` email sends in service code; preserve the fire-and-forget pattern.
- Don't read JWT from headers; the cookie is the only auth channel here.
- When adding a server route, follow the `routes → controllers → services → repositories` split (wire new deps in `container.ts`), with zod schemas in `*.schemas.ts` and a `validate*` middleware in front. Don't read `req.body`/`req.params` directly in controllers.
- Emails: templates in `email/templates.ts` return `{ html, text }`, escape every interpolated value with `escapeHtml`, and take TTLs from `auth.constants.ts` (`formatDuration`) — never hard-code durations.
- Background jobs live in `modules/auth/auth.jobs.ts` and are started/stopped in `server.ts`; they must skip while `db.isConnected()` is false and never throw.
- Client form validation (`features/auth/validation.ts`) runs the `@repo/shared` schemas — change rules there, never in a page. `toApiError` exposes server field errors as `fields` (`{ email: "..." }`); show them via `Input`'s `error` prop. The reset page moves the token from `/reset-password/:token` into history state; `index.html` sets `referrer: no-referrer`.
- When adding a client API call, add it to `lib/api/auth.api.ts` (or a new sibling), then a hook in `features/auth/{queries,mutations}.ts`, then a typed shape in `features/auth/auth.types.ts` (request/user types re-exported from `@repo/shared`). Don't call `api` directly from components.
