import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app";
import { createContainer } from "../../src/container";
import { createMemoryDatabase } from "../../src/infra/database/memory/memory.database";
import { createMemoryUserRepository } from "../../src/infra/database/memory/memoryUser.repository";
import { createFakeMailer } from "../helpers/mailer";

// Real limiters, in-memory database. Each test file gets fresh module state,
// so the counters start at zero here. Tests share the counters, so each one
// uses its own route or email.
const app = createApp(
  createContainer({
    db: createMemoryDatabase(),
    users: createMemoryUserRepository(),
    mailer: createFakeMailer(),
  }),
);

const login = (email: string) =>
  request(app)
    .post("/api/v1/auth/login")
    .send({ email, password: "Wrong1!x" });

describe("auth rate limiting", () => {
  it("limits login per account, without blocking other accounts or routes", async () => {
    for (let i = 0; i < 10; i++) {
      await login("victim@example.com").expect(401);
    }
    // Same account, different casing: still the same counter.
    const blocked = await login("VICTIM@example.com").expect(429);
    expect(blocked.body).toMatchObject({ success: false, code: "RATE_LIMITED" });

    await login("someone-else@example.com").expect(401);
    await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "victim@example.com" })
      .expect(200);
  });

  it("limits signup", async () => {
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post("/api/v1/auth/signup")
        .send({ name: "x", email: `user${i}@example.com`, password: "Password1!" })
        .expect(201);
    }
    await request(app)
      .post("/api/v1/auth/signup")
      .send({ name: "x", email: "user6@example.com", password: "Password1!" })
      .expect(429);
  });

  it("limits reset-password attempts", async () => {
    const token = "A".repeat(43);
    for (let i = 0; i < 10; i++) {
      await request(app)
        .post(`/api/v1/auth/reset-password/${token}`)
        .send({ password: "Password1!" })
        .expect(400);
    }
    await request(app)
      .post(`/api/v1/auth/reset-password/${token}`)
      .send({ password: "Password1!" })
      .expect(429);
  });
});
