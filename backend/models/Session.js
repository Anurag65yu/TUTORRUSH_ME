import mongoose from "mongoose";

const sessionActivitySchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        "SESSION_STARTED",
        "MEETING_LINK_OPENED",
        "SESSION_END_REQUESTED",
        "SESSION_END_REQUEST_DECLINED",
        "SESSION_ENDED",
      ],
      required: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    actorRole: {
      type: String,
      enum: ["STUDENT", "TUTOR", "ADMIN"],
      required: true,
    },
    occurredAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false }
);

const sessionSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
      unique: true,
    },

    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
    },

    tutorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Tutor",
      required: true,
    },

    teachingMode: {
      type: String,
      enum: ["ONLINE", "OFFLINE"],
      required: true,
    },

    status: {
      type: String,
      enum: [
        "SCHEDULED",
        "IN_PROGRESS",
        "COMPLETED",
        "CANCELLED",
      ],
      default: "SCHEDULED",
      required: true,
    },

    scheduledStart: {
      type: Date,
      required: true,
    },

    scheduledEnd: {
      type: Date,
      required: true,
    },

    actualStart: Date,
    actualEnd: Date,
    startedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    startedByRole: {
      type: String,
      enum: ["STUDENT", "TUTOR"],
    },
    endedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
    endedByRole: {
      type: String,
      enum: ["STUDENT", "TUTOR"],
    },
    activity: {
      type: [sessionActivitySchema],
      default: [],
    },
    studentEndRequestStatus: {
      type: String,
      enum: ["NONE", "PENDING", "DECLINED", "CONFIRMED"],
      default: "NONE",
    },
    studentEndRequestedAt: Date,
    studentEndRespondedAt: Date,
    billableDurationMs: {
      type: Number,
      min: 1,
      validate: Number.isSafeInteger,
    },
    finalAmountPaise: {
      type: Number,
      min: 1,
      validate: Number.isSafeInteger,
    },

    location: {
      city: String,
      state: String,
      country: String,
      address: String,
    },

    meetingProvider: {
      type: String,
      maxlength: 100,
    },

    meetingReference: {
      type: String,
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

sessionSchema.pre("validate", function () {
  if (
    this.scheduledStart &&
    this.scheduledEnd &&
    this.scheduledEnd <= this.scheduledStart
  ) {
    this.invalidate(
      "scheduledEnd",
      "Session end must be later than its start."
    );
  }

  if (
    this.actualStart &&
    this.actualEnd &&
    this.actualEnd <= this.actualStart
  ) {
    this.invalidate(
      "actualEnd",
      "Actual session end must be later than its start."
    );
  }
});

sessionSchema.add({
  joinAllowedFrom: Date,
  joinAllowedUntil: Date,
});

sessionSchema.index({ tutorId: 1, scheduledStart: 1 });
sessionSchema.index({ studentId: 1, scheduledStart: 1 });

export default mongoose.model("Session", sessionSchema);
