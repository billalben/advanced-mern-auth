/** Parsed request data stored by `validateAll` (read via `getValidated`). */
export interface ValidatedRequestData {
  body?: unknown;
  params?: unknown;
  query?: unknown;
}

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  isVerified: boolean;
  createdAt: Date;
  lastLogin: Date | null;
}

export interface AuthResult {
  user: PublicUser;
  token: string;
}
