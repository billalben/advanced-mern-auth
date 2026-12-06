import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { createContainer } from "../../src/container";

// No database connection in this file: the server must still answer, with
// 503s for anything that needs MongoDB.
const app = createApp(createContainer());

describe("when MongoDB is unreachable", () => {
  it("still serves routes that don't need the database", async () => {
    await request(app).get("/").expect(200);
  });

  it("reports unhealthy on both health endpoints", async () => {
    for (const path of ["/health", "/api/health"]) {
      const res = await request(app).get(path).expect(503);
      expect(res.body).toMatchObject({
        success: false,
        data: { status: "error", db: "unavailable" },
      });
    }
  });

  it("answers auth routes immediately with 503 DATABASE_UNAVAILABLE", async () => {
    const started = Date.now();

    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "user@example.com", password: "Password1!" })
      .expect(503);

    expect(res.body).toMatchObject({
      success: false,
      code: "DATABASE_UNAVAILABLE",
    });
    // Not waiting on Mongoose's 10s query buffering.
    expect(Date.now() - started).toBeLessThan(2_000);

    await request(app).get("/api/v1/auth/check-auth").expect(503);
  });
});
