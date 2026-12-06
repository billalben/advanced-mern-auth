import { describe, expect, it } from "vitest";
import { z } from "zod";
import { formatZodError } from "../../src/shared/http/zodFormatter";

describe("formatZodError", () => {
  it("joins nested issue paths with dots", () => {
    const result = z
      .object({ body: z.object({ email: z.string().min(1, "required") }) })
      .safeParse({ body: { email: "" } });

    if (result.success) throw new Error("Expected validation to fail");

    expect(formatZodError(result.error)).toEqual([
      { path: "body.email", message: "required" },
    ]);
  });

  it("labels top-level issues as (root)", () => {
    const result = z.string().min(1, "required").safeParse("");

    if (result.success) throw new Error("Expected validation to fail");

    expect(formatZodError(result.error)).toEqual([
      { path: "(root)", message: "required" },
    ]);
  });
});
