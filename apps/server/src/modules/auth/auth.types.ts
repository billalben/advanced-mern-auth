import type { PublicUserOf } from "@repo/shared";

/** Parsed request data stored by `validateAll` (read via `getValidated`). */
export interface ValidatedRequestData {
  body?: unknown;
  params?: unknown;
  query?: unknown;
}

/** The user as the API exposes it (shape shared with the client). */
export type PublicUser = PublicUserOf<Date>;

export interface AuthResult {
  user: PublicUser;
  token: string;
}
