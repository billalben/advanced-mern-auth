// Mirrors the server's zod schemas (apps/server/src/modules/auth/auth.schemas.ts)
// so users get instant feedback. The server stays the source of truth.
export const NAME_MAX_LENGTH = 100;
export const EMAIL_MAX_LENGTH = 254;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_BYTES = 72;

export type FieldErrors<K extends string> = Partial<Record<K, string>>;

const byteLength = (value: string): number =>
  new TextEncoder().encode(value).length;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f]/;

export const validateName = (name: string): string | undefined => {
  const trimmed = name.trim();
  if (!trimmed) return "Name is required";
  if (trimmed.length > NAME_MAX_LENGTH) {
    return `Name must be at most ${NAME_MAX_LENGTH} characters`;
  }
  if (CONTROL_CHARS.test(trimmed)) return "Name contains invalid characters";
  return undefined;
};

export const validateEmail = (email: string): string | undefined => {
  const trimmed = email.trim();
  if (!trimmed) return "Email is required";
  if (trimmed.length > EMAIL_MAX_LENGTH) {
    return `Email must be at most ${EMAIL_MAX_LENGTH} characters`;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return "Invalid email address";
  return undefined;
};

export const validateNewPassword = (password: string): string | undefined => {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;
  }
  if (byteLength(password) > PASSWORD_MAX_BYTES) {
    return `Password must be at most ${PASSWORD_MAX_BYTES} bytes`;
  }
  if (!/[A-Za-z]/.test(password)) return "Password must contain a letter";
  if (!/[0-9]/.test(password)) return "Password must contain a number";
  if (!/[^A-Za-z0-9]/.test(password)) {
    return "Password must contain a special character";
  }
  return undefined;
};

/** Keeps only the entries that have an error message. */
export const compactErrors = <K extends string>(
  errors: Record<K, string | undefined>,
): FieldErrors<K> =>
  Object.fromEntries(
    Object.entries(errors).filter(([, message]) => message !== undefined),
  ) as FieldErrors<K>;
