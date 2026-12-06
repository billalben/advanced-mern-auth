import type { PublicUserOf } from "@repo/shared";
import type { SessionTokens } from "./auth.tokens";

/** Parsed request data stored by `validateAll` (read via `getValidated`). */
export interface ValidatedRequestData {
  body?: unknown;
  params?: unknown;
  query?: unknown;
}

/** The user as the API exposes it (shape shared with the client). */
export type PublicUser = PublicUserOf<Date>;

/** A signed-in user plus the access/refresh tokens the controller sets as cookies. */
export interface AuthResult {
  user: PublicUser;
  tokens: SessionTokens;
}
