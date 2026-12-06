import type { Request } from "express";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { AppError } from "../../src/shared/errors/AppError";
import { isMongoConnectivityError } from "../../src/infra/database/mongo/connection";
import { createErrorHandler } from "../../src/shared/middlewares/errors/errorHandler";
import { createFakeResponse } from "../helpers/fakes";

const errorHandler = createErrorHandler({
  isDatabaseConnectivityError: isMongoConnectivityError,
});

const run = (error: unknown) => {
  const res = createFakeResponse();
  errorHandler(error, {} as Request, res, vi.fn());
  return res;
};

describe("errorHandler", () => {
  it("maps ZodError to a 400 validation envelope with field paths", () => {
    const result = z
      .object({ body: z.object({ email: z.string().min(1, "required") }) })
      .safeParse({ body: { email: "" } });

    if (result.success) throw new Error("Expected validation to fail");

    const res = run(result.error);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: "Validation failed",
      code: "VALIDATION_ERROR",
      data: { fields: [{ path: "body.email", message: "required" }] },
    });
  });

  it("maps AppError to its status and code", () => {
    const res = run(AppError.conflict("User already exists", "EMAIL_TAKEN"));

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: "User already exists",
      code: "EMAIL_TAKEN",
    });
  });

  it.each([
    [{ status: 400, type: "entity.parse.failed" }, 400, "INVALID_JSON"],
    [{ status: 413, type: "entity.too.large" }, 413, "PAYLOAD_TOO_LARGE"],
    [{ statusCode: 400 }, 400, "BAD_REQUEST"],
  ])("maps body-parser error %o to %i %s", (props, status, code) => {
    const res = run(Object.assign(new Error("raw parser detail"), props));

    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, code }),
    );
    expect(JSON.stringify(res.json.mock.calls[0]?.[0])).not.toContain(
      "raw parser detail",
    );
  });

  it("does not treat a 5xx status on an error as a client error", () => {
    const res = run(Object.assign(new Error("boom"), { status: 502 }));
    expect(res.status).toHaveBeenCalledWith(500);
  });

  it("hides internal error details behind a generic 500", () => {
    const res = run(new Error("database password leaked"));

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: "Internal server error",
    });
    expect(JSON.stringify(res.json.mock.calls[0]?.[0])).not.toContain(
      "database password leaked",
    );
  });

  it.each([
    ["a lost connection", Object.assign(new Error("connection lost"), { name: "MongoNetworkError" })],
    ["a buffered query timeout", new Error("Operation `users.findOne()` buffering timed out after 10000ms")],
  ])("maps %s to a 503 DATABASE_UNAVAILABLE", (_label, error) => {
    const res = run(error);

    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith({
      success: false,
      message: "Service temporarily unavailable. Please try again shortly.",
      code: "DATABASE_UNAVAILABLE",
    });
  });
});
