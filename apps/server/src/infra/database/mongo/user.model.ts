import {
  Schema,
  model,
  type HydratedDocument,
  type InferSchemaType,
} from "mongoose";

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    lastLogin: {
      type: Date,
      default: Date.now,
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    resetPasswordTokenHash: { type: String, select: false },
    resetPasswordExpiresAt: { type: Date },
    verificationTokenHash: { type: String, select: false },
    verificationTokenExpiresAt: { type: Date },
    verificationAttempts: { type: Number, default: 0 },
    verificationCodeSentAt: { type: Date },
    verificationCodesSentInWindow: { type: Number, default: 0 },
    verificationWindowStartedAt: { type: Date },
    tokenVersion: { type: Number, default: 0 },
  },
  {
    timestamps: true,
  },
);

// Reset links look users up by token hash; without an index every request
// scans the collection. Sparse: the field is unset for most users.
userSchema.index({ resetPasswordTokenHash: 1 }, { sparse: true });

export type UserAttrs = InferSchemaType<typeof userSchema>;
export type UserDoc = HydratedDocument<UserAttrs>;

export const UserModel = model<UserAttrs>("User", userSchema);
