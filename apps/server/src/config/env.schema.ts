import { z } from "zod";

/** Treats a missing or blank value (e.g. `RESEND_API_KEY=`) as not set. */
const optionalString = <T extends z.ZodType<string>>(schema: T) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    schema.optional(),
  );

export const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  PORT: z.coerce.number().int().positive().default(5011),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  MONGODB_DB_NAME: z.string().min(1).default("authDB"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  CLIENT_URL: z.string().url("CLIENT_URL must be a valid URL"),
  TRUST_PROXY: z
    .string()
    .default("1")
    .transform((value) => {
      if (value === "true") return true;
      if (value === "false") return false;
      const hops = Number(value);
      return Number.isInteger(hops) && hops >= 0 ? hops : value;
    }),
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
