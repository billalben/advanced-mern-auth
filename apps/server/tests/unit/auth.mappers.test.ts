import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { toPublicUser } from "../../src/modules/auth/auth.mappers";

describe("toPublicUser", () => {
  it("maps only public fields and stringifies the id", () => {
    const id = new Types.ObjectId();
    const createdAt = new Date("2026-01-01T00:00:00.000Z");
    const lastLogin = new Date("2026-02-01T00:00:00.000Z");

    const user = toPublicUser({
      _id: id,
      email: "user@example.com",
      name: "Test",
      isVerified: true,
      createdAt,
      lastLogin,
    });

    expect(user).toEqual({
      id: id.toString(),
      email: "user@example.com",
      name: "Test",
      isVerified: true,
      createdAt,
      lastLogin,
    });
    expect(user).not.toHaveProperty("password");
  });
});
