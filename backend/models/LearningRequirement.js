import mongoose from "mongoose";

const timeSlotSchema = new mongoose.Schema(
  {
    startAt: {
      type: Date,
      required: true,
    },
    endAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false }
);

timeSlotSchema.pre("validate", function () {
  if (
    this.startAt &&
    this.endAt &&
    this.endAt <= this.startAt
  ) {
    this.invalidate(
      "endAt",
      "End time must be later than start time."
    );
  }
});

const learningRequirementSchema = new mongoose.Schema(
  {
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Student",
      required: true,
      index: true,
    },

    subjectId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Subject",
      required: true,
    },

    topicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Topic",
    },

    customTopic: {
      type: String,
      trim: true,
      maxlength: 150,
    },

    difficulty: {
      type: String,
      enum: ["BEGINNER", "INTERMEDIATE", "ADVANCED"],
      required: true,
    },

    description: {
      type: String,
      trim: true,
      maxlength: 2000,
    },

    durationMinutes: {
      type: Number,
      required: true,
      min: 1,
      max: 1440,
      validate: {
        validator: Number.isSafeInteger,
        message: "Duration must be a whole number of minutes.",
      },
    },

    budget: {
      maxAmountPaise: {
        type: Number,
        required: true,
        min: 0,
        validate: {
          validator: Number.isSafeInteger,
          message: "Budget must be a whole number of paise.",
        },
      },

      currency: {
        type: String,
        enum: ["INR"],
        default: "INR",
        required: true,
      },
    },

    preferredTimeSlots: {
      type: [timeSlotSchema],
      default: [],
    },

    teachingMode: {
      type: String,
      enum: ["ONLINE", "OFFLINE", "EITHER"],
      required: true,
      default: "EITHER",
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
      coordinatesCapturedAt: Date,
    },

    status: {
      type: String,
      enum: [
        "ACTIVE",
        "MATCHED",
        "CLOSED",
        "CANCELLED",
      ],
      default: "ACTIVE",
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

// Exactly one of topicId or customTopic must be provided.
learningRequirementSchema.pre("validate", function () {
  const hasTopicId = this.topicId != null;
  const hasCustomTopic =
    typeof this.customTopic === "string" &&
    this.customTopic.trim().length > 0;

  if (hasTopicId === hasCustomTopic) {
    this.invalidate(
      "topicId",
      "Provide either a catalogue topic or a custom topic, not both."
    );
  }

  if (
    this.teachingMode === "OFFLINE" &&
    !this.location?.city?.trim()
  ) {
    this.invalidate(
      "location.city",
      "A city is required for offline learning."
    );
  }
});

learningRequirementSchema.index({
  studentId: 1,
  status: 1,
  createdAt: -1,
});

learningRequirementSchema.index({
  subjectId: 1,
  topicId: 1,
  status: 1,
});

learningRequirementSchema.index({
  status: 1,
  teachingMode: 1,
});

learningRequirementSchema.index({
  "location.coordinates": "2dsphere",
});

export default mongoose.model(
  "LearningRequirement",
  learningRequirementSchema
);
