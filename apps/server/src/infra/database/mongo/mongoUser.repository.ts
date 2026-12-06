import { isValidObjectId } from "mongoose";
import type {
  ExpiringHash,
  NewUser,
  User,
} from "../../../modules/auth/user.entity";
import {
  EmailTakenError,
  type UserRepository,
} from "../../../modules/auth/user.repository";
import { UserModel, type UserDoc } from "./user.model";

// The secret fields are `select: false` on the schema; the repository always
// loads them so the domain object is complete. `toPublicUser` strips them.
const WITH_SECRETS = "+verificationTokenHash +resetPasswordTokenHash";

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === 11000;

const toUser = (doc: UserDoc): User => ({
  id: doc._id.toString(),
  email: doc.email,
  name: doc.name,
  passwordHash: doc.password,
  isVerified: doc.isVerified,
  lastLogin: doc.lastLogin,
  createdAt: doc.createdAt,
  tokenVersion: doc.tokenVersion ?? 0,
  verificationCodeHash: doc.verificationTokenHash ?? null,
  verificationCodeExpiresAt: doc.verificationTokenExpiresAt ?? null,
  verificationAttempts: doc.verificationAttempts ?? 0,
  resetTokenHash: doc.resetPasswordTokenHash ?? null,
  resetTokenExpiresAt: doc.resetPasswordExpiresAt ?? null,
});

const toUserOrNull = (doc: UserDoc | null): User | null =>
  doc ? toUser(doc) : null;

const updateById = async (
  id: string,
  update: Record<string, unknown>,
): Promise<User | null> => {
  if (!isValidObjectId(id)) return null;
  const doc = await UserModel.findByIdAndUpdate(id, update, {
    new: true,
  }).select(WITH_SECRETS);
  return toUserOrNull(doc);
};

export const createMongoUserRepository = (): UserRepository => ({
  async findById(id) {
    if (!isValidObjectId(id)) return null;
    return toUserOrNull(await UserModel.findById(id).select(WITH_SECRETS));
  },

  async findByEmail(email) {
    return toUserOrNull(
      await UserModel.findOne({ email }).select(WITH_SECRETS),
    );
  },

  async create(input: NewUser) {
    try {
      const doc = await UserModel.create({
        email: input.email,
        name: input.name,
        password: input.passwordHash,
        verificationTokenHash: input.verificationCodeHash,
        verificationTokenExpiresAt: input.verificationCodeExpiresAt,
        verificationAttempts: 0,
      });
      return toUser(doc);
    } catch (error) {
      // Two signups for the same email can race past the service's check;
      // the unique index rejects the second one.
      if (isDuplicateKeyError(error)) throw new EmailTakenError(input.email);
      throw error;
    }
  },

  async setVerificationCode(id, code: ExpiringHash) {
    await updateById(id, {
      $set: {
        verificationTokenHash: code.hash,
        verificationTokenExpiresAt: code.expiresAt,
        verificationAttempts: 0,
      },
    });
  },

  async registerVerificationAttempt(email, now) {
    const doc = await UserModel.findOneAndUpdate(
      {
        email,
        isVerified: false,
        verificationTokenExpiresAt: { $gt: now },
      },
      { $inc: { verificationAttempts: 1 } },
      { new: true },
    ).select(WITH_SECRETS);
    return toUserOrNull(doc);
  },

  markVerified(id, now) {
    return updateById(id, {
      $set: { isVerified: true, verificationAttempts: 0, lastLogin: now },
      $unset: { verificationTokenHash: 1, verificationTokenExpiresAt: 1 },
    });
  },

  recordLogin(id, now) {
    return updateById(id, { $set: { lastLogin: now } });
  },

  async setResetToken(id, token: ExpiringHash) {
    await updateById(id, {
      $set: {
        resetPasswordTokenHash: token.hash,
        resetPasswordExpiresAt: token.expiresAt,
      },
    });
  },

  async findByValidResetToken(hash, now) {
    const doc = await UserModel.findOne({
      resetPasswordTokenHash: hash,
      resetPasswordExpiresAt: { $gt: now },
    }).select(WITH_SECRETS);
    return toUserOrNull(doc);
  },

  async completePasswordReset(id, tokenHash, passwordHash) {
    if (!isValidObjectId(id)) return null;
    const doc = await UserModel.findOneAndUpdate(
      { _id: id, resetPasswordTokenHash: tokenHash },
      {
        $set: { password: passwordHash },
        $inc: { tokenVersion: 1 },
        $unset: { resetPasswordTokenHash: 1, resetPasswordExpiresAt: 1 },
      },
      { new: true },
    ).select(WITH_SECRETS);
    return toUserOrNull(doc);
  },
});
