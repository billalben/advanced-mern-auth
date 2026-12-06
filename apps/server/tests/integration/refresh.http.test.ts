import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../src/shared/middlewares/security/rateLimiter", () => {
  const passThrough = (_req: unknown, _res: unknown, next: () => void): void => next();
  return {
    apiLimiter: passThrough,
    authLimiters: new Proxy({}, { get: () => passThrough }),
  };
});

import { createApp } from "../../src/app";
import { createContainer } from "../../src/container";
import { resetTestDb, startTestDb, stopTestDb } from "../helpers/db";
import { lastVerificationCode } from "../helpers/email";
import { createFakeMailer } from "../helpers/mailer";

const signupBody = {
  name: "Test User",
  email: "user@example.com",
  password: "Password1!",
};

const mailer = createFakeMailer();
const app = createApp(createContainer({ mailer }));

const setCookies = (headers: Record<string, unknown>): string[] => {
  const raw = headers["set-cookie"] as string | string[] | undefined;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
};
const cookieNamed = (headers: Record<string, unknown>, name: string) =>
  setCookies(headers).find((cookie) => cookie.startsWith(`${name}=`));

/** Signs up, verifies, and returns an agent holding both session cookies. */
const signedInAgent = async () => {
  const agent = request.agent(app);
  await agent.post("/api/v1/auth/signup").send(signupBody).expect(201);
  const code = lastVerificationCode(mailer.sendVerification);
  const verify = await agent
    .post("/api/v1/auth/verify-email")
    .send({ email: signupBody.email, code })
    .expect(200);
  return { agent, verify };
};

beforeAll(startTestDb);
beforeEach(async () => {
  await resetTestDb();
  vi.clearAllMocks();
});
afterAll(stopTestDb);

describe("session cookies", () => {
  it("sets a short access cookie on / and a refresh cookie scoped to the auth routes", async () => {
    const { verify } = await signedInAgent();

    const access = cookieNamed(verify.headers, "token");
    const refresh = cookieNamed(verify.headers, "refresh");

    expect(access).toMatch(/Path=\/;/);
    expect(access).toMatch(/Max-Age=900;/);
    expect(refresh).toMatch(/Path=\/api\/v1\/auth;/);
    expect(refresh).toMatch(/Max-Age=604800;/);
    for (const cookie of [access, refresh]) {
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("SameSite=Strict");
    }
  });

  it("answers requireAuth failures with UNAUTHENTICATED, the client's cue to refresh", async () => {
    const res = await request(app).get("/api/v1/auth/check-auth").expect(401);
    expect(res.body).toMatchObject({ success: false, code: "UNAUTHENTICATED" });
  });
});

describe("POST /api/v1/auth/refresh", () => {
  it("issues new cookies from the refresh cookie alone", async () => {
    const { agent, verify } = await signedInAgent();
    const refreshCookie = cookieNamed(verify.headers, "refresh")?.split(";")[0] ?? "";

    // Only the refresh cookie, as when the access cookie has expired.
    const res = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", refreshCookie)
      .expect(200);

    expect(res.body).toMatchObject({ success: true, data: { email: signupBody.email } });
    expect(cookieNamed(res.headers, "token")).toBeDefined();
    expect(cookieNamed(res.headers, "refresh")).toBeDefined();

    // The agent (cookie jar) keeps working after its own refresh.
    await agent.post("/api/v1/auth/refresh").expect(200);
    await agent.get("/api/v1/auth/check-auth").expect(200);
  });

  it("rejects a missing or invalid refresh token and clears both cookies", async () => {
    const missing = await request(app).post("/api/v1/auth/refresh").expect(401);
    expect(missing.body).toMatchObject({ code: "INVALID_REFRESH_TOKEN" });

    const invalid = await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", "refresh=not-a-jwt")
      .expect(401);
    expect(cookieNamed(invalid.headers, "token")).toMatch(/Expires=Thu, 01 Jan 1970/);
    expect(cookieNamed(invalid.headers, "refresh")).toMatch(/Expires=Thu, 01 Jan 1970/);
  });

  it("does not accept an access token as a refresh token", async () => {
    const { verify } = await signedInAgent();
    const accessValue = cookieNamed(verify.headers, "token")?.split(";")[0]?.split("=")[1];

    await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", `refresh=${accessValue}`)
      .expect(401);
  });

  it("stops working after logout-all", async () => {
    const { agent, verify } = await signedInAgent();
    const refreshCookie = cookieNamed(verify.headers, "refresh")?.split(";")[0] ?? "";

    await agent.post("/api/v1/auth/logout-all").expect(200);

    await request(app)
      .post("/api/v1/auth/refresh")
      .set("Cookie", refreshCookie)
      .expect(401);
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("clears both cookies with their own paths", async () => {
    const { agent } = await signedInAgent();

    const res = await agent.post("/api/v1/auth/logout").expect(200);

    expect(cookieNamed(res.headers, "token")).toMatch(/Path=\/;.*Expires=Thu, 01 Jan 1970/);
    expect(cookieNamed(res.headers, "refresh")).toMatch(
      /Path=\/api\/v1\/auth;.*Expires=Thu, 01 Jan 1970/,
    );
    await agent.post("/api/v1/auth/refresh").expect(401);
  });
});
