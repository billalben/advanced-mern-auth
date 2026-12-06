import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { UserModel } from "../../src/infra/database/mongo/user.model";
import { startTestDb, stopTestDb } from "../helpers/db";

beforeAll(startTestDb);
afterAll(stopTestDb);

describe("Mongo user model", () => {
  it("indexes the email (unique) and the reset token hash", async () => {
    const indexes = await UserModel.collection.indexes();
    const byKey = (field: string) =>
      indexes.find((index) => Object.keys(index.key).join() === field);

    expect(byKey("email")).toMatchObject({ unique: true });
    expect(byKey("resetPasswordTokenHash")).toMatchObject({ sparse: true });
    expect(byKey("createdAt")).toMatchObject({
      partialFilterExpression: { isVerified: false },
    });
  });
});
