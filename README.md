# advanced-mern-auth

Full-stack authentication app: signup, email verification, login, forgot/reset password — React 19 + Vite client, Express 5 + MongoDB server.

[![pnpm](https://img.shields.io/badge/pnpm-9.15.0-F69220?logo=pnpm&logoColor=white)](https://pnpm.io)
[![node](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![license](https://img.shields.io/badge/license-MIT-blue)](./LICENSE)

## About

A small, opinionated MERN authentication reference app. Two apps under
[`apps/`](./apps) and one shared package under [`packages/`](./packages):

- **`apps/client`** — React 19 + Vite 8 + TypeScript 6 (prerelease, pinned) + Tailwind 4 + TanStack Query + react-router-dom v7 + axios + motion.
- **`apps/server`** — Express 5 + Mongoose 8 + zod validation + tsup (ESM, Node 22) + pino logging + Resend for transactional email.
- **`packages/shared`** (`@repo/shared`) — zod schemas, input limits, and API types used by both apps, so the form rules and the server rules can't drift.
- **`packages/shared`** (`@repo/shared`) — zod schemas, input limits, and API types used by both apps, so the form rules and the server rules can't drift.

Both apps are runnable independently but are designed to work together — the
client talks to the server exclusively over `/api/v1/auth/*`.

## Features

- Signup with email + password (zod-validated; password must be 8–128 bytes, contain a letter, digit, and special character, must not contain the email, and must not appear in a known data breach — checked via Have I Been Pwned with k-anonymity).
- 6-digit email verification code (1-hour TTL), tied to the account email and locked after 5 wrong attempts, delivered via Resend; new codes are limited to one a minute and five an hour per account.
- Welcome email after successful verification.
- Login with argon2id-hashed credentials (older bcrypt hashes are upgraded on the next login); unverified accounts are sent to the verification page instead of receiving a session.
- Forgot-password flow with a single-use reset token (30-minute TTL).
- Reset-password confirmation email.
- Stateless sessions: a 15-minute access JWT plus a refresh JWT (7 days sliding, 30 days max), both in httpOnly `sameSite: "strict"` cookies. The client refreshes silently when the access token expires.
- Logout, and "log out of all devices" (invalidates every issued session).
- `checkAuth` endpoint + React Query cache as the single source of truth on the client.
- Server hardening: Helmet, CORS pinned to `CLIENT_URL` with credentials, mongo-sanitize, JSON parsing, cookie parsing, request IDs in logs (with cookies and reset tokens redacted), size limits on every input, and rate limiting (100 req / 15 min on `/api`, plus per-route and per-account limits on sensitive auth routes; optional Redis store for several instances).
- DB-aware `GET /health` endpoint for deploy platforms.

## Architecture

```
apps/
├── client/   React 19 + Vite 8 + TS 6 + Tailwind 4 + TanStack Query
└── server/   Express 5 + Mongoose 8 + zod + tsup + Resend (email)
packages/
└── shared/   @repo/shared: zod schemas, limits, API types (TypeScript source, no build step)
```

The server is the only API surface — the client is a pure SPA. See each app's
README for details.

The server is database-agnostic: auth logic depends on a `UserRepository`
interface, and `apps/server/src/container.ts` picks the implementation
(MongoDB today, plus an in-memory one for tests). See
[Swapping the database](./apps/server/README.md#swapping-the-database).

## Prerequisites

- **Node.js** `>=20` (pinned via `engines` in the root `package.json`).
- **pnpm** `9.15.0` — install with `npm i -g pnpm@9.15.0` or `corepack enable && corepack prepare pnpm@9.15.0 --activate`.
- **MongoDB** reachable at the URI you put in `apps/server/.env` (default `mongodb://127.0.0.1:27017`). The server connects with `dbName` from `MONGODB_DB_NAME` (default `authDB`). No `docker-compose` is shipped — run your own `mongod`.
- **Resend** account + API key + a verified sender (set `RESEND_API_KEY`, `EMAIL_FROM_EMAIL`, `EMAIL_FROM_NAME`). Optional: without them the app runs with email disabled, and in development the codes and reset links are printed in the server log.

## Quickstart

```bash
git clone <repo-url> advanced-mern-auth
cd advanced-mern-auth

pnpm install

cp apps/server/.env.example apps/server/.env
# then edit apps/server/.env and fill in MONGODB_URI, JWT_SECRET, RESEND_API_KEY,
# EMAIL_FROM_EMAIL, EMAIL_FROM_NAME, and CLIENT_URL

pnpm dev:server    # http://localhost:5011  (terminal 1)
pnpm dev:client    # http://localhost:5173  (terminal 2)
```

Open `http://localhost:5173` and sign up. The verification code will be sent
through Resend to the address you configured.

## Available scripts

Run from the repo root:

| Script                      | What it does                                         |
| --------------------------- | ---------------------------------------------------- |
| `pnpm dev:server`           | `tsx watch src/server.ts` (default port 5011)        |
| `pnpm build:server`         | `tsup` → `apps/server/dist`                          |
| `pnpm start:server`         | Run the compiled server with `NODE_ENV=production`   |
| `pnpm typecheck:server`     | `tsc --noEmit` for the server                        |
| `pnpm dev:client`           | Vite dev server (http://localhost:5173)              |
| `pnpm build:client`         | `tsc -b && vite build`                               |
| `pnpm --filter client lint` | oxlint on the client (the server has no lint script) |

There are no root-level `test`, `lint`, or `format` scripts — each app owns its
own tooling.

## License

[MIT](./LICENSE)
