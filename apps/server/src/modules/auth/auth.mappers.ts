import type { PublicUser } from "./auth.types";

export interface PublicUserSource {
  _id: { toString: () => string };
  email: string;
  name: string;
  isVerified: boolean;
  createdAt: Date;
  lastLogin: Date;
}

export const toPublicUser = (user: PublicUserSource): PublicUser => ({
  id: user._id.toString(),
  email: user.email,
  name: user.name,
  isVerified: user.isVerified,
  createdAt: user.createdAt,
  lastLogin: user.lastLogin,
});
