import { z } from "zod";

/** Treats a missing or blank value (e.g. `RESEND_API_KEY=`) as not set. */
const optionalString = <T extends z.ZodType<string>>(schema: T) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    schema.optional(),
  );

export const envSchema = z.object({
  // Required, no default: a production server that forgot it would otherwise
  // run as "development" (insecure cookies, dev logging, emails in the log).
  NODE_ENV: z.enum(["development", "production", "test"], {
    error: 'NODE_ENV is required: "development", "production", or "test"',
  }),
  PORT: z.coerce.number().int().positive().default(5011),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  MONGODB_DB_NAME: z.string().min(1).default("authDB"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  // Optional key for hashing stored verification codes / reset tokens. When
  // unset it is derived from JWT_SECRET (see shared/crypto/hashToken.ts).
  TOKEN_HASH_SECRET: optionalString(
    z.string().min(32, "TOKEN_HASH_SECRET must be at least 32 characters"),
  ),
  CLIENT_URL: z.string().url("CLIENT_URL must be a valid URL"),
  // Trust X-Forwarded-For only behind a real proxy: set this to the number of
  // proxy hops (e.g. 1). Trusting a hop that doesn't exist lets clients spoof
  // their IP and bypass the rate limiters.
  TRUST_PROXY: z
    .string()
    .default("false")
    .transform((value) => {
      if (value === "true") return true;
      if (value === "false") return false;
      const hops = Number(value);
      return Number.isInteger(hops) && hops >= 0 ? hops : value;
    }),
  // Rejects new passwords found in public breaches via the Have I Been Pwned
  // range API (k-anonymity: only 5 hex chars of a SHA-1 are sent). Fails open.
  PASSWORD_BREACH_CHECK: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  // Shared store for the rate limiters, needed when running several server
  // instances. Unset: each process counts in memory.
  REDIS_URL: optionalString(z.string().url("REDIS_URL must be a valid URL")),
  // Email is optional: when any of these are missing the server still starts
  // and email sending is disabled (see modules/auth/email/config.ts).
  EMAIL_PROVIDER: z.enum(["resend"]).default("resend"),
  RESEND_API_KEY: optionalString(z.string()),
  EMAIL_FROM_EMAIL: optionalString(
    z.email("EMAIL_FROM_EMAIL must be a valid email"),
  ),
  EMAIL_FROM_NAME: optionalString(z.string()),
});

export type Env = z.infer<typeof envSchema>;

export const parseEnv = (source: NodeJS.ProcessEnv = process.env) =>
  envSchema.safeParse(source);
