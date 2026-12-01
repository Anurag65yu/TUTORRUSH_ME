import mongoose from "mongoose";

const studentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    educationLevel: {
      type: String,
      enum: [
        "SCHOOL",
        "UNDERGRADUATE",
        "POSTGRADUATE",
        "OTHER",
      ],
      default: "UNDERGRADUATE",
      required: true,
    },

    institution: {
      type: String,
      trim: true,
      maxlength: 200,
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

    preferredTeachingModes: {
      type: [
        {
          type: String,
          enum: ["ONLINE", "OFFLINE"],
        },
      ],
      default: ["ONLINE"],
    },

    subjects: {
      type: [
        {
          type: String,
          trim: true,
          maxlength: 100,
        },
      ],
      default: [],
    },

    appointmentLockVersion: {
      type: Number,
      default: 0,
      select: false,
    },

    learningPreferences: {
      type: String,
      trim: true,
      maxlength: 1000,
    },
  },
  {
    timestamps: true,
  }
);

studentSchema.index({
  "location.coordinates": "2dsphere",
});

export default mongoose.model("Student", studentSchema);
