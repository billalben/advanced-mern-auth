import { AxiosError } from "axios";
import type {
  ForgotPasswordInput,
  LoginInput,
  ResetPasswordInput,
  SignupInput,
  User,
  VerifyEmailInput,
} from "../../features/auth/auth.types";
import { api } from "./client";
import { isBackendUnavailableError } from "./health.api";

export interface ApiError {
  status: number;
  message: string;
  code?: string;
  /** Server validation errors by field name (e.g. `{ email: "Invalid email address" }`). */
  fields?: Record<string, string>;
}

/** `[{ path: "body.email", message }]` → `{ email: message }` (first message per field). */
const toFieldErrors = (
  fields: { path: string; message: string }[] | undefined,
): Record<string, string> | undefined => {
  if (!fields?.length) return undefined;
  const result: Record<string, string> = {};
  for (const { path, message } of fields) {
    const name = path.replace(/^(body|params|query)\./, "");
    result[name] ??= message;
  }
  return result;
};

export interface ApiFailureBody {
  success: false;
  message: string;
  code?: string;
  data?: { fields?: { path: string; message: string }[] };
}

export interface ApiSuccess<T> {
  success: true;
  message?: string;
  data: T;
}

export const toApiError = (error: unknown): ApiError => {
  if (isBackendUnavailableError(error)) {
    const status = error instanceof AxiosError ? (error.response?.status ?? 0) : 0;
    return {
      status,
      message: "The server is unavailable right now. Please try again in a moment.",
      code: "BACKEND_UNAVAILABLE",
    };
  }

  if (error instanceof AxiosError) {
    const status = error.response?.status ?? 0;
    const data = error.response?.data as ApiFailureBody | undefined;
    const message = data?.message ?? error.message ?? "Request failed";
    const code = data?.code;
    const fields = toFieldErrors(data?.data?.fields);
    return {
      status,
      message,
      ...(code ? { code } : {}),
      ...(fields ? { fields } : {}),
    };
  }
  return { status: 0, message: "Request failed" };
};

export const extractErrorMessage = (error: unknown): string =>
  toApiError(error).message;

export interface SignupResult {
  name: string;
  email: string;
}

export const authApi = {
  signup: async (data: SignupInput): Promise<SignupResult> => {
    const { data: body } = await api.post<ApiSuccess<SignupResult>>(
      "/signup",
      data,
    );
    return body.data;
  },

  login: async (data: LoginInput): Promise<User> => {
    const { data: body } = await api.post<ApiSuccess<User>>("/login", data);
    return body.data;
  },

  logout: async (): Promise<void> => {
    await api.post("/logout");
  },

  /** Ends every session of the current user, on all devices. */
  logoutAll: async (): Promise<void> => {
    await api.post("/logout-all");
  },

  verifyEmail: async (data: VerifyEmailInput): Promise<User> => {
    const { data: body } = await api.post<ApiSuccess<User>>(
      "/verify-email",
      data,
    );
    return body.data;
  },

  resendVerification: async (email: string): Promise<string> => {
    const { data: body } = await api.post<ApiSuccess<null>>(
      "/resend-verification",
      { email },
    );
    return body.message ?? "";
  },

  checkAuth: async (): Promise<User | null> => {
    try {
      const { data: body } = await api.get<ApiSuccess<User>>("/check-auth");
      return body.data;
    } catch (error) {
      if (error instanceof AxiosError && error.response?.status === 401) {
        return null;
      }
      throw error;
    }
  },

  forgotPassword: async (data: ForgotPasswordInput): Promise<string> => {
    const { data: body } = await api.post<ApiSuccess<null>>(
      "/forgot-password",
      data,
    );
    return body.message ?? "";
  },

  resetPassword: async ({
    token,
    password,
  }: ResetPasswordInput): Promise<string> => {
    const { data: body } = await api.post<ApiSuccess<null>>(
      `/reset-password/${token}`,
      { password },
    );
    return body.message ?? "";
  },
};
