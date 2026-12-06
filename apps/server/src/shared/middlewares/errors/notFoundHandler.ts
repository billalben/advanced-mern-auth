import type { RequestHandler } from "express";
import { fail } from "../../http/response";

// The URL is not echoed back: it may contain a reset token.
export const notFoundHandler: RequestHandler = (_req, res) => {
  fail(res, 404, "Route not found", {
    code: "ROUTE_NOT_FOUND",
  });
};
