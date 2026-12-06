import type { Mock } from "vitest";

export const lastVerificationCode = (mock: Mock): string => {
  const call = mock.mock.lastCall;
  if (!call) throw new Error("Verification email was not sent");
  return call[1] as string;
};

export const lastResetURL = (mock: Mock): string => {
  const call = mock.mock.lastCall;
  if (!call) throw new Error("Password reset email was not sent");
  return call[1] as string;
};

export const lastResetToken = (mock: Mock): string => {
  const url = new URL(lastResetURL(mock));
  const token = url.pathname.split("/").pop();
  if (!token) throw new Error("Reset URL did not contain a token");
  return token;
};
