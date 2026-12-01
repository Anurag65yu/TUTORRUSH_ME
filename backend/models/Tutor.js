import mongoose from "mongoose";

const qualificationSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    institution: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    year: {
      type: Number,
      required: true,
      min: 1950,
      max: 2100,
    },
    subject: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    documentReference: {
      type: String,
      select: false,
    },
    documentName: {
      type: String,
      select: false,
      maxlength: 200,
    },
    documentMimeType: {
      type: String,
      select: false,
      enum: ["application/pdf", "image/jpeg", "image/png"],
    },
    documentSizeBytes: {
      type: Number,
      select: false,
      min: 1,
      max: 5 * 1024 * 1024,
    },
    documentUploadedAt: {
      type: Date,
      select: false,
    },
  },
  { _id: true }
);

const identityDocumentSchema = new mongoose.Schema(
  {
    reference: { type: String, select: false },
    name: { type: String, select: false, maxlength: 200 },
    mimeType: {
      type: String,
      select: false,
      enum: ["application/pdf", "image/jpeg", "image/png"],
    },
    sizeBytes: {
      type: Number,
      select: false,
      min: 1,
      max: 5 * 1024 * 1024,
    },
    uploadedAt: { type: Date, select: false },
  },
  { _id: false }
);

const expertiseSchema = new mongoose.Schema(
  {
    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },
    topicIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Topic",
      },
    ],
    customTopics: [
      {
        type: String,
        trim: true,
        maxlength: 100,
      },
    ],
  },
  { _id: false }
);

const qualificationVerificationSchema = new mongoose.Schema(
  {
    qualificationId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    status: {
      type: String,
      enum: ["PENDING", "VERIFIED", "REJECTED"],
      default: "PENDING",
      required: true,
    },
    provider: { type: String, maxlength: 100 },
    reference: { type: String, select: false, maxlength: 500 },
    checkedAt: Date,
    notes: { type: String, maxlength: 1000 },
  },
  { _id: true }
);

const weeklySlotSchema = new mongoose.Schema(
  {
    dayOfWeek: {
      type: Number,
      min: 0,
      max: 6,
      required: true,
    },
    startTime: {
      type: String,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
      required: true,
    },
    endTime: {
      type: String,
      match: /^([01]\d|2[0-3]):[0-5]\d$/,
      required: true,
    },
  },
  { _id: false }
);

weeklySlotSchema.pre("validate", function () {
  if (this.startTime && this.endTime && this.endTime <= this.startTime) {
    this.invalidate(
      "endTime",
      "Weekly slot end time must be later than its start time."
    );
  }
});

const tutorSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    bio: {
      type: String,
      trim: true,
      maxlength: 2000,
    },

    qualifications: {
      type: [qualificationSchema],
      default: [],
    },

    identityDocument: {
      type: identityDocumentSchema,
      default: undefined,
    },

    qualificationVerification: {
      type: [qualificationVerificationSchema],
      default: [],
      select: false,
    },

    expertise: {
      type: [expertiseSchema],
      default: [],
    },

    experienceYears: {
      type: Number,
      min: 0,
      max: 80,
      default: 0,
    },

    teachingModes: {
      type: [
        {
          type: String,
          enum: ["ONLINE", "OFFLINE"],
        },
      ],
      required: true,
      validate: {
        validator: value =>
          Array.isArray(value) && value.length > 0,
        message: "At least one teaching mode is required.",
      },
    },

    pricing: {
      hourlyRatePaise: {
        type: Number,
        min: 1,
        validate: {
          validator: value => value === undefined || Number.isSafeInteger(value),
          message: "Hourly rate must be a safe integer in paise.",
        },
      },
      currency: {
        type: String,
        enum: ["INR"],
        default: "INR",
        required: true,
      },
    },

    availability: {
      timeZone: {
        type: String,
        validate: {
          validator: value => {
            try {
              new Intl.DateTimeFormat("en-US", { timeZone: value });
              return true;
            } catch {
              return false;
            }
          },
          message: "A valid IANA timezone is required.",
        },
      },
      weeklySlots: {
        type: [weeklySlotSchema],
        default: [],
      },
    },

    location: {
      city: { type: String, trim: true, maxlength: 100 },
      state: { type: String, trim: true, maxlength: 100 },
      country: { type: String, trim: true, maxlength: 100 },
      coordinates: {
        type: {
          type: String,
          enum: ["Point"],
        },
        coordinates: {
          type: [Number],
          default: undefined,
          validate: {
            validator: function (value) {
              return (
                value.length === 2 &&
                value.every(Number.isFinite) &&
                value[0] >= -180 &&
                value[0] <= 180 &&
                value[1] >= -90 &&
                value[1] <= 90
              );
            },
            message: "Coordinates must be [longitude, latitude].",
          },
        },
      },
    },

    verificationStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
      required: true,
    },

    applicationStatus: {
      type: String,
      enum: [
        "DRAFT",
        "SUBMITTED",
        "INTERVIEW_SCHEDULED",
        "INTERVIEW_COMPLETED",
        "APPROVED",
        "REJECTED",
        "REMOVED",
      ],
      default() {
        if (this.verificationStatus === "APPROVED") return "APPROVED";
        if (this.verificationStatus === "REJECTED") return "REJECTED";
        return "SUBMITTED";
      },
      required: true,
    },

    applicationSubmittedAt: Date,

    interview: {
      scheduledAt: Date,
      meetingUrl: { type: String, trim: true, maxlength: 2000 },
      scheduledBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    },

    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },

    reviewedAt: Date,

    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    removalReason: {
      type: String,
      trim: true,
      maxlength: 1000,
    },

    ratingAverage: {
      type: Number,
      min: 0,
      max: 5,
      default: 0,
    },

    reviewCount: {
      type: Number,
      min: 0,
      default: 0,
      validate: Number.isSafeInteger,
    },

    profileStatus: {
      type: String,
      enum: ["DRAFT", "ACTIVE", "INACTIVE"],
      default: "DRAFT",
      required: true,
    },

    acceptingRequests: {
      type: Boolean,
      default: false,
      required: true,
    },

    appointmentLockVersion: {
      type: Number,
      default: 0,
      select: false,
    },

    payoutLockVersion: {
      type: Number,
      default: 0,
      select: false,
    },
  },
  {
    timestamps: true,
  }
);

tutorSchema.index({
  verificationStatus: 1,
  profileStatus: 1,
});

tutorSchema.index({
  "expertise.subjectId": 1,
  "expertise.topicIds": 1,
});

tutorSchema.index({
  "location.coordinates": "2dsphere",
});

export default mongoose.model("Tutor", tutorSchema);
