import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import { UserModel } from "../../src/infra/database/mongo/user.model";

let mongod: MongoMemoryServer | undefined;

export const startTestDb = async (): Promise<void> => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "auth_test" });
  await UserModel.init();
};

export const resetTestDb = async (): Promise<void> => {
  const { collections } = mongoose.connection;
  await Promise.all(
    Object.values(collections).map((collection) => collection.deleteMany({})),
  );
};

export const stopTestDb = async (): Promise<void> => {
  await mongoose.disconnect();
  await mongod?.stop();
  mongod = undefined;
};
