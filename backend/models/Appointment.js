import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },

    tutorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tutor",
      required: true,
      index: true,
    },

    requirementId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "LearningRequirement",
      required: true,
      index: true,
    },

    scheduledStart: {
      type: Date,
      required: true,
    },

    scheduledEnd: {
      type: Date,
      required: true,
    },

    durationMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 1440,
      validate: Number.isSafeInteger,
    },

    teachingMode: {
      type: String,
      enum: ["ONLINE", "OFFLINE"],
      required: true,
    },

    location: {
      city: { type: String, trim: true, maxlength: 100 },
      state: { type: String, trim: true, maxlength: 100 },
      country: { type: String, trim: true, maxlength: 100 },
      address: { type: String, trim: true, maxlength: 500 },
      coordinates: {
        type: {
          type: String,
          enum: ["Point"],
        },
        coordinates: {
          type: [Number],
          default: undefined,
          validate: {
            validator: value =>
              value.length === 2 &&
              Number.isFinite(value[0]) &&
              value[0] >= -180 &&
              value[0] <= 180 &&
              Number.isFinite(value[1]) &&
              value[1] >= -90 &&
              value[1] <= 90,
            message: "Coordinates must be [longitude, latitude].",
          },
        },
      },
      coordinatesCapturedAt: Date,
    },

    // Price snapshots preserve the agreed amount even if tutor rates change.
    hourlyRatePaise: {
      type: Number,
      required: true,
      min: 1,
      validate: Number.isSafeInteger,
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
        "PENDING",
        "ACCEPTED",
        "CONFIRMED",
        "IN_PROGRESS",
        "SESSION_COMPLETED",
        "COMPLETED",
        "REJECTED",
        "CANCELLED",
      ],
      default: "PENDING",
      required: true,
    },

    paymentStatus: {
      type: String,
      enum: [
        "NOT_REQUIRED",
        "PENDING",
        "PAID",
        "FAILED",
        "REFUND_PENDING",
        "REFUNDED",
      ],
      default: "PENDING",
      required: true,
    },

    cancellationReason: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    cancelledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    cancelledAt: Date,
    sessionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Session",
    },
    confirmedAt: Date,
    completedAt: Date,
  },
  {
    timestamps: true,
  }
);

// Validate the scheduled duration and offline location.
appointmentSchema.pre("validate", function () {
  if (
    this.scheduledStart &&
    this.scheduledEnd &&
    this.scheduledEnd <= this.scheduledStart
  ) {
    this.invalidate(
      "scheduledEnd",
      "Appointment end must be after its start."
    );
  }

  if (
    this.scheduledStart &&
    this.scheduledEnd &&
    Number.isSafeInteger(this.durationMinutes) &&
    this.scheduledEnd > this.scheduledStart
  ) {
    const actualMinutes =
      (this.scheduledEnd.getTime() -
        this.scheduledStart.getTime()) /
      60000;

    if (actualMinutes !== this.durationMinutes) {
      this.invalidate(
        "durationMinutes",
        "Duration must match the scheduled start and end."
      );
    }
  }

  if (
    this.teachingMode === "OFFLINE" &&
    !this.location?.city?.trim()
  ) {
    this.invalidate(
      "location.city",
      "A city is required for offline appointments."
    );
  }
});

appointmentSchema.index({
  studentId: 1,
  status: 1,
  scheduledStart: 1,
});

appointmentSchema.index({
  tutorId: 1,
  status: 1,
  scheduledStart: 1,
});

appointmentSchema.index(
  { sessionId: 1 },
  { unique: true, sparse: true }
);

export default mongoose.model("Appointment", appointmentSchema);
