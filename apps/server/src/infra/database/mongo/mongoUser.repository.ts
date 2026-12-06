import { isValidObjectId } from "mongoose";
import type {
  CodeSendPolicy,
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
  lastLogin: doc.lastLogin ?? null,
  createdAt: doc.createdAt,
  tokenVersion: doc.tokenVersion ?? 0,
  verificationCodeHash: doc.verificationTokenHash ?? null,
  verificationCodeExpiresAt: doc.verificationTokenExpiresAt ?? null,
  verificationAttempts: doc.verificationAttempts ?? 0,
  verificationCodeSentAt: doc.verificationCodeSentAt ?? null,
  verificationCodesSentInWindow: doc.verificationCodesSentInWindow ?? 0,
  verificationWindowStartedAt: doc.verificationWindowStartedAt ?? null,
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
        verificationCodeSentAt: input.verificationCodeSentAt,
        verificationCodesSentInWindow: 1,
        verificationWindowStartedAt: input.verificationCodeSentAt,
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

  async issueVerificationCode(
    id,
    code: ExpiringHash,
    now: Date,
    policy: CodeSendPolicy,
  ) {
    if (!isValidObjectId(id)) return false;

    const windowStart = new Date(now.getTime() - policy.windowMs);
    const cooldownElapsed = {
      $or: [
        { verificationCodeSentAt: null },
        {
          verificationCodeSentAt: {
            $lte: new Date(now.getTime() - policy.cooldownMs),
          },
        },
      ],
    };
    const newCode = {
      verificationTokenHash: code.hash,
      verificationTokenExpiresAt: code.expiresAt,
      verificationAttempts: 0,
      verificationCodeSentAt: now,
    };

    // Each step is a single conditional update, so concurrent requests can't
    // both pass the checks.
    const sameWindow = await UserModel.updateOne(
      {
        _id: id,
        isVerified: false,
        verificationWindowStartedAt: { $gt: windowStart },
        verificationCodesSentInWindow: { $lt: policy.maxPerWindow },
        ...cooldownElapsed,
      },
      { $set: newCode, $inc: { verificationCodesSentInWindow: 1 } },
    );
    if (sameWindow.modifiedCount === 1) return true;

    const nextWindow = await UserModel.updateOne(
      {
        _id: id,
        isVerified: false,
        $and: [
          {
            $or: [
              { verificationWindowStartedAt: null },
              { verificationWindowStartedAt: { $lte: windowStart } },
            ],
          },
          cooldownElapsed,
        ],
      },
      {
        $set: {
          ...newCode,
          verificationCodesSentInWindow: 1,
          verificationWindowStartedAt: now,
        },
      },
    );
    return nextWindow.modifiedCount === 1;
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

  async deleteStaleUnverified(createdBefore, email) {
    const result = await UserModel.deleteMany({
      isVerified: false,
      createdAt: { $lt: createdBefore },
      ...(email !== undefined ? { email } : {}),
    });
    return result.deletedCount;
  },

  async replacePasswordHash(id, currentHash, newHash) {
    if (!isValidObjectId(id)) return false;
    const result = await UserModel.updateOne(
      { _id: id, password: currentHash },
      { $set: { password: newHash } },
    );
    return result.modifiedCount === 1;
  },

  revokeSessions(id) {
    return updateById(id, { $inc: { tokenVersion: 1 } });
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
