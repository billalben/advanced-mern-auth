import type { ValidatedRequestData } from "../../modules/auth/auth.types";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
      validated?: ValidatedRequestData;
    }
  }
}

export {};
