import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  getValidated,
  validate,
  validateAll,
} from "../../src/shared/middlewares/validate";

const asRequest = (value: Record<string, unknown>): Request =>
  value as unknown as Request;

const asResponse = {} as Response;

describe("validateAll", () => {
  it("stores parsed body data in req.validated", () => {
    const req = asRequest({ body: { email: "  USER@Example.com " } });
    const next = vi.fn();

    validateAll(
      z.object({ body: z.object({ email: z.string().trim().toLowerCase() }) }),
    )(req, asResponse, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.validated).toEqual({ body: { email: "user@example.com" } });
  });

  it("forwards a ZodError when validation fails", () => {
    const req = asRequest({ body: { email: "bad" } });
    const next = vi.fn();

    validateAll(
      z.object({ body: z.object({ email: z.email("Invalid email address") }) }),
    )(req, asResponse, next);

    expect(next.mock.calls[0]?.[0]).toBeInstanceOf(z.ZodError);
  });
});

describe("validate", () => {
  it("merges a single validated source into existing data", () => {
    const req = asRequest({
      body: { name: "Test" },
      validated: { query: { page: "1" } },
    });
    const next = vi.fn();

    validate(z.object({ name: z.string().min(1) }), "body")(
      req,
      asResponse,
      next,
    );

    expect(next).toHaveBeenCalledWith();
    expect(req.validated).toEqual({
      query: { page: "1" },
      body: { name: "Test" },
    });
  });

  it("forwards a ZodError for a single source", () => {
    const req = asRequest({ body: { name: "" } });
    const next = vi.fn();

    validate(z.object({ name: z.string().min(1, "required") }), "body")(
      req,
      asResponse,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toBeInstanceOf(z.ZodError);
  });
});

describe("getValidated", () => {
  it("throws when the validator middleware was not applied", () => {
    expect(() => getValidated(asRequest({}))).toThrow(
      "Validator middleware not applied",
    );
  });

  it("returns the validated payload", () => {
    const req = asRequest({ validated: { body: { name: "Test" } } });
    expect(getValidated(req)).toEqual({ body: { name: "Test" } });
  });
});
