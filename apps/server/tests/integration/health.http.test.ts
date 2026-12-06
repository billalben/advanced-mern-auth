import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { createContainer } from "../../src/container";
import { startTestDb, stopTestDb } from "../helpers/db";

// Uses the real rate limiter (not mocked here) to prove health polling
// is never throttled.
const app = createApp(createContainer());

beforeAll(startTestDb);
afterAll(stopTestDb);

describe("GET /api/health", () => {
  it("reports database health under /api for the client proxy", async () => {
    const res = await request(app).get("/api/health").expect(200);

    expect(res.body).toMatchObject({
      success: true,
      data: { status: "ok", db: "connected" },
    });
  });

  it("is not counted by the /api rate limiter", async () => {
    // apiLimiter allows 100 requests per window.
    for (let i = 0; i < 105; i++) {
      await request(app).get("/api/health").expect(200);
    }

    const res = await request(app).get("/api/v1/auth/check-auth");
    expect(res.status).toBe(401);
  });
});
