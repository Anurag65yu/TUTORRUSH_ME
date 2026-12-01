import mongoose from "mongoose";

const withdrawalRequestSchema = new mongoose.Schema(
  {
    tutorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tutor",
      required: true,
      index: true,
    },
    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },
    payoutMethod: {
      type: String,
      enum: ["UPI", "BANK"],
      required: true,
    },
    destinationLabel: {
      type: String,
      required: true,
      maxlength: 200,
    },
    payoutDetailsCiphertext: {
      type: String,
      required: true,
      select: false,
    },
    payoutDetailsIv: {
      type: String,
      required: true,
      select: false,
    },
    payoutDetailsAuthTag: {
      type: String,
      required: true,
      select: false,
    },
    status: {
      type: String,
      enum: ["REQUESTED", "APPROVED", "REJECTED", "PAID"],
      default: "REQUESTED",
      required: true,
      index: true,
    },
    adminNote: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    reviewedAt: Date,
    paidAt: Date,
    payoutReference: {
      type: String,
      trim: true,
      maxlength: 100,
    },
  },
  { timestamps: true }
);

withdrawalRequestSchema.index({ tutorId: 1, createdAt: -1 });

export default mongoose.model("WithdrawalRequest", withdrawalRequestSchema);
