import { z } from "zod";
import dotenv from "dotenv";
import { parseEnv } from "./env.schema";

dotenv.config();

const parsed = parseEnv();

if (!parsed.success) {
  console.error(
    "Invalid environment variables:",
    z.prettifyError(parsed.error),
  );
  process.exit(1);
}

export const env = parsed.data;
export type { Env } from "./env.schema";
