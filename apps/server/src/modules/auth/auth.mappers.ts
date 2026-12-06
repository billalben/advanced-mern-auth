import type { PublicUser } from "./auth.types";
import type { User } from "./user.entity";

/** The only user shape that leaves the server. Never return `User` directly. */
export const toPublicUser = (
  user: Pick<User, "id" | "email" | "name" | "isVerified" | "createdAt" | "lastLogin">,
): PublicUser => ({
  id: user.id,
  email: user.email,
  name: user.name,
  isVerified: user.isVerified,
  createdAt: user.createdAt,
  lastLogin: user.lastLogin,
});
