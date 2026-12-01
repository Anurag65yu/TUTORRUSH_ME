import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 100,
    },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    },

    passwordHash: {
      type: String,
      required: false,
      select: false,
    },

    googleSub: {
      type: String,
      trim: true,
      unique: true,
      sparse: true,
      select: false,
    },

    avatarUrl: {
      type: String,
      trim: true,
      maxlength: 2048,
    },

    googlePicture: {
      type: String,
      trim: true,
      maxlength: 2048,
    },

    avatarStoragePath: {
      type: String,
      select: false,
    },

    role: {
      type: String,
      enum: ["STUDENT", "TUTOR", "ADMIN"],
      required: true,
    },

    roles: {
      type: [
        {
          type: String,
          enum: ["STUDENT", "TUTOR", "ADMIN"],
        },
      ],
      default: function () {
        return this.role ? [this.role] : [];
      },
      validate: {
        validator: value =>
          Array.isArray(value) && new Set(value).size === value.length,
        message: "Roles must not contain duplicates.",
      },
    },

    phone: {
      type: String,
      trim: true,
    },

    accountStatus: {
      type: String,
      enum: ["ACTIVE", "SUSPENDED", "DEACTIVATED"],
      default: "ACTIVE",
      required: true,
    },

    emailVerified: {
      type: Boolean,
      default: false,
      required: true,
    },

    emailVerificationTokenHash: {
      type: String,
      select: false,
    },

    emailVerificationExpiresAt: {
      type: Date,
      select: false,
    },

    passwordResetTokenHash: {
      type: String,
      select: false,
    },

    passwordResetExpiresAt: {
      type: Date,
      select: false,
    },

    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
  }
);

export default mongoose.model("User", userSchema);