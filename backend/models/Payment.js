import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
      index: true,
    },

    payerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    provider: {
      type: String,
      enum: ["RAZORPAY", "DEMO"],
      required: true,
    },

    providerOrderId: {
      type: String,
      trim: true,
    },

    providerPaymentId: {
      type: String,
      trim: true,
    },

    amountPaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
    },

    currency: {
      type: String,
      enum: ["INR"],
      default: "INR",
      required: true,
    },

    status: {
      type: String,
      enum: [
        "CREATED",
        "PENDING",
        "SUCCESS",
        "FAILED",
        "REFUND_PENDING",
        "REFUNDED",
      ],
      default: "CREATED",
      required: true,
    },

    providerSignatureVerified: {
      type: Boolean,
      default: false,
      required: true,
    },

    idempotencyKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },

    verifiedAt: Date,

    failureCode: {
      type: String,
      maxlength: 100,
    },

    failureMessage: {
      type: String,
      maxlength: 500,
    },

    refundAmountPaise: {
      type: Number,
      min: 0,
      validate: Number.isSafeInteger,
    },

    refundId: {
      type: String,
      trim: true,
    },

    refundRequestStartedAt: Date,

    refundedAt: Date,
  },
  {
    timestamps: true,
  }
);

paymentSchema.index(
  { provider: 1, providerOrderId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerOrderId: { $type: "string" },
    },
  }
);

paymentSchema.index(
  { provider: 1, providerPaymentId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      providerPaymentId: { $type: "string" },
    },
  }
);

paymentSchema.index({ appointmentId: 1, createdAt: -1 });

export default mongoose.model("Payment", paymentSchema);
