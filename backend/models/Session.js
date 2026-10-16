
const mongoose = require("mongoose");

const sessionSchema = new mongoose.Schema(
  {
    bookingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Booking",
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

module.exports = mongoose.model("Session", sessionSchema);
