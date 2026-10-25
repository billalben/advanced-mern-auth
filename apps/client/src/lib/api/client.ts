import axios, { AxiosError } from "axios";
import { queryClient } from "../query/client";
import { queryKeys } from "../query/keys";

export const api = axios.create({
  baseURL: "/api/auth",
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

api.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (error instanceof AxiosError && error.response?.status === 401) {
      queryClient.setQueryData(queryKeys.auth.me(), null);
    }

    return Promise.reject(error);
  },
);
