import jwt from "jsonwebtoken";
import { Types } from "mongoose";
import request from "supertest";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("../../src/shared/middlewares/security/rateLimiter", () => {
  const passThrough = (
    _req: unknown,
    _res: unknown,
    next: () => void,
  ): void => next();
  return {
    apiLimiter: passThrough,
    authLimiters: new Proxy({}, { get: () => passThrough }),
  };
});

import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { createContainer } from "../../src/container";
import { resetTestDb, startTestDb, stopTestDb } from "../helpers/db";
import { lastResetToken, lastVerificationCode } from "../helpers/email";
import { createFakeMailer } from "../helpers/mailer";

const PASSWORD = "Password1!";
const NEW_PASSWORD = "NewPassword2@";

const signupBody = {
  name: "Test User",
  email: "user@example.com",
  password: PASSWORD,
};

const mailer = createFakeMailer();
const app = createApp(createContainer({ mailer }));

const getSetCookie = (headers: Record<string, unknown>): string => {
  const raw = headers["set-cookie"] as string | string[] | undefined;
  if (!raw) throw new Error("Expected a set-cookie header");
  return Array.isArray(raw) ? raw.join(";") : raw;
};

beforeAll(async () => {
  await startTestDb();
});

beforeEach(async () => {
  await resetTestDb();
  vi.clearAllMocks();
});

afterAll(async () => {
  await stopTestDb();
});

describe("POST /api/v1/auth/signup", () => {
  it("returns a validation envelope with field paths for invalid input", async () => {
    const res = await request(app)
      .post("/api/v1/auth/signup")
      .send({ name: "", email: "not-an-email", password: "short" })
      .expect(400);

    expect(res.body).toMatchObject({
      success: false,
      message: "Validation failed",
      code: "VALIDATION_ERROR",
    });

    const fields = res.body.data.fields as Array<{ path: string }>;
    expect(fields.map((field) => field.path)).toEqual(
      expect.arrayContaining(["body.name", "body.email", "body.password"]),
    );
  });

  it("creates an unverified user and sends a verification email", async () => {
    const res = await request(app)
      .post("/api/v1/auth/signup")
      .send(signupBody)
      .expect(201);

    expect(res.body).toMatchObject({
      success: true,
      message: "User created successfully",
      data: { name: signupBody.name, email: signupBody.email },
    });
    expect(res.body.data).not.toHaveProperty("password");
    expect(mailer.sendVerification).toHaveBeenCalledWith(
      signupBody.email,
      expect.stringMatching(/^\d{6}$/),
    );
  });

  it("normalizes email case and rejects duplicate accounts", async () => {
    await request(app)
      .post("/api/v1/auth/signup")
      .send({ ...signupBody, email: "User@Example.com" })
      .expect(201);

    const code = lastVerificationCode(
      mailer.sendVerification,
    );
    await request(app).post("/api/v1/auth/verify-email").send({ email: signupBody.email, code }).expect(200);

    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: "user@example.com", password: PASSWORD })
      .expect(200);

    const duplicate = await request(app)
      .post("/api/v1/auth/signup")
      .send({ ...signupBody, email: "USER@example.com" })
      .expect(409);

    expect(duplicate.body).toMatchObject({
      success: false,
      code: "EMAIL_TAKEN",
    });
  });
});

describe("signup → verify → check-auth", () => {
  it("sets an httpOnly cookie and returns the user from check-auth", async () => {
    const agent = request.agent(app);
    await agent.post("/api/v1/auth/signup").send(signupBody).expect(201);

    const code = lastVerificationCode(
      mailer.sendVerification,
    );
    const verify = await agent
      .post("/api/v1/auth/verify-email")
      .send({ email: signupBody.email, code })
      .expect(200);

    const cookie = getSetCookie(verify.headers);
    expect(cookie).toContain("token=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Strict");
    expect(cookie).not.toContain("Secure");

    expect(verify.body).toMatchObject({
      success: true,
      message: "Email verified successfully",
      data: { email: signupBody.email, isVerified: true },
    });
    expect(verify.body.data).not.toHaveProperty("password");

    const me = await agent.get("/api/v1/auth/check-auth").expect(200);
    expect(me.body).toMatchObject({
      success: true,
      data: { email: signupBody.email, isVerified: true },
    });
  });

  it("rejects check-auth without a token", async () => {
    const res = await request(app)
      .get("/api/v1/auth/check-auth")
      .expect(401);

    expect(res.body).toMatchObject({
      success: false,
      message: "Unauthorized - no token provided",
    });
  });

  it("rejects tampered tokens, tokens without a user id, and tokens for missing users", async () => {
    await request(app)
      .get("/api/v1/auth/check-auth")
      .set("Cookie", "token=not-a-jwt")
      .expect(401);

    const withoutUserId = jwt.sign({ ver: 0 }, env.JWT_SECRET, {
      expiresIn: "1d",
    });
    await request(app)
      .get("/api/v1/auth/check-auth")
      .set("Cookie", `token=${withoutUserId}`)
      .expect(401);

    const token = jwt.sign(
      { userId: new Types.ObjectId().toString(), ver: 0 },
      env.JWT_SECRET,
      { expiresIn: "1d" },
    );

    await request(app)
      .get("/api/v1/auth/check-auth")
      .set("Cookie", `token=${token}`)
      .expect(401);
  });
});

describe("POST /api/v1/auth/resend-verification", () => {
  it("returns the same generic response for unknown emails", async () => {
    const res = await request(app)
      .post("/api/v1/auth/resend-verification")
      .send({ email: "nobody@example.com" })
      .expect(200);

    expect(res.body).toMatchObject({
      success: true,
      message: "If an account with that email is unverified, a new code has been sent",
    });
    expect(mailer.sendVerification).not.toHaveBeenCalled();
  });

  it("answers 429 RESEND_LIMITED when a code was just sent", async () => {
    await request(app).post("/api/v1/auth/signup").send(signupBody).expect(201);

    const res = await request(app)
      .post("/api/v1/auth/resend-verification")
      .send({ email: signupBody.email })
      .expect(429);

    expect(res.body).toMatchObject({ success: false, code: "RESEND_LIMITED" });
    expect(mailer.sendVerification).toHaveBeenCalledTimes(1);
  });
});

describe("POST /api/v1/auth/login", () => {
  it("blocks login until the email is verified", async () => {
    await request(app).post("/api/v1/auth/signup").send(signupBody).expect(201);

    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ email: signupBody.email, password: PASSWORD })
      .expect(403);

    expect(res.body).toMatchObject({
      success: false,
      message: "Please verify your email before logging in",
      code: "EMAIL_NOT_VERIFIED",
    });
    expect(res.headers["set-cookie"]).toBeUndefined();
  });
});

describe("password reset", () => {
  it("does not reveal whether an account exists", async () => {
    const res = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "nobody@example.com" })
      .expect(200);

    expect(res.body).toMatchObject({ success: true });
    expect(mailer.sendPasswordReset).not.toHaveBeenCalled();
  });

  it("answers the same way for a registered email", async () => {
    await request(app).post("/api/v1/auth/signup").send(signupBody).expect(201);

    const unknown = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "nobody@example.com" })
      .expect(200);
    const known = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: signupBody.email })
      .expect(200);

    expect(known.body).toEqual(unknown.body);
    // Let the background work finish so it can't leak into the next test.
    await vi.waitFor(() => expect(mailer.sendPasswordReset).toHaveBeenCalled());
  });

  it("resets the password and invalidates the previous session", async () => {
    const agent = request.agent(app);
    await agent.post("/api/v1/auth/signup").send(signupBody).expect(201);

    const code = lastVerificationCode(
      mailer.sendVerification,
    );
    await agent.post("/api/v1/auth/verify-email").send({ email: signupBody.email, code }).expect(200);
    await agent.get("/api/v1/auth/check-auth").expect(200);

    await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: signupBody.email })
      .expect(200);

    // The reset is prepared in the background after the response.
    await vi.waitFor(() => expect(mailer.sendPasswordReset).toHaveBeenCalled());
    const resetToken = lastResetToken(
      mailer.sendPasswordReset,
    );
    await request(app)
      .post(`/api/v1/auth/reset-password/${resetToken}`)
      .send({ password: NEW_PASSWORD })
      .expect(200);

    await agent.get("/api/v1/auth/check-auth").expect(401);
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: signupBody.email, password: PASSWORD })
      .expect(401);
    await request(app)
      .post("/api/v1/auth/login")
      .send({ email: signupBody.email, password: NEW_PASSWORD })
      .expect(200);
  });
});

describe("POST /api/v1/auth/logout", () => {
  it("clears the auth cookie", async () => {
    const agent = request.agent(app);
    await agent.post("/api/v1/auth/signup").send(signupBody).expect(201);

    const code = lastVerificationCode(
      mailer.sendVerification,
    );
    await agent.post("/api/v1/auth/verify-email").send({ email: signupBody.email, code }).expect(200);

    const res = await agent.post("/api/v1/auth/logout").expect(200);
    expect(getSetCookie(res.headers)).toContain("token=;");

    await agent.get("/api/v1/auth/check-auth").expect(401);
  });
});

describe("POST /api/v1/auth/logout-all", () => {
  it("requires a session", async () => {
    await request(app).post("/api/v1/auth/logout-all").expect(401);
  });

  it("ends the session on every device", async () => {
    const laptop = request.agent(app);
    await laptop.post("/api/v1/auth/signup").send(signupBody).expect(201);
    const code = lastVerificationCode(mailer.sendVerification);
    await laptop
      .post("/api/v1/auth/verify-email")
      .send({ email: signupBody.email, code })
      .expect(200);

    const phone = request.agent(app);
    await phone
      .post("/api/v1/auth/login")
      .send({ email: signupBody.email, password: PASSWORD })
      .expect(200);
    await phone.get("/api/v1/auth/check-auth").expect(200);

    const res = await laptop.post("/api/v1/auth/logout-all").expect(200);
    expect(getSetCookie(res.headers)).toContain("token=;");

    await laptop.get("/api/v1/auth/check-auth").expect(401);
    await phone.get("/api/v1/auth/check-auth").expect(401);
  });
});

describe("app-level routes", () => {
  it("serves the root welcome message", async () => {
    const res = await request(app).get("/").expect(200);

    expect(res.body).toMatchObject({
      success: true,
      message: "welcome to the api",
    });
  });

  it("reports database health", async () => {
    const res = await request(app).get("/health").expect(200);

    expect(res.body).toMatchObject({
      success: true,
      data: { status: "ok", db: "connected" },
    });
  });
});

describe("malformed requests", () => {
  it("answers invalid JSON with 400 INVALID_JSON", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email": ')
      .expect(400);

    expect(res.body).toMatchObject({ success: false, code: "INVALID_JSON" });
  });

  it("answers a body over 10kb with 413 PAYLOAD_TOO_LARGE", async () => {
    const res = await request(app)
      .post("/api/v1/auth/signup")
      .send({ ...signupBody, name: "a".repeat(20_000) })
      .expect(413);

    expect(res.body).toMatchObject({
      success: false,
      code: "PAYLOAD_TOO_LARGE",
    });
  });
});

describe("unknown routes", () => {
  it("returns the not-found envelope", async () => {
    const res = await request(app)
      .get("/api/does-not-exist")
      .expect(404);

    expect(res.body).toMatchObject({
      success: false,
      code: "ROUTE_NOT_FOUND",
    });
  });
});
