import mongoose from "mongoose";

const livePointSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["Point"],
      required: true,
    },
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: value =>
          value.length === 2 &&
          Number.isFinite(value[0]) &&
          value[0] >= -180 &&
          value[0] <= 180 &&
          Number.isFinite(value[1]) &&
          value[1] >= -90 &&
          value[1] <= 90,
        message: "Live location must use valid [longitude, latitude] coordinates.",
      },
    },
  },
  { _id: false }
);

const positionSchema = new mongoose.Schema(
  {
    point: { type: livePointSchema, required: true },
    accuracyMeters: { type: Number, required: true, min: 0, max: 1000 },
    updatedAt: { type: Date, required: true },
  },
  { _id: false }
);

const appointmentLiveLocationSchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
      unique: true,
    },
    studentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    tutorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    studentConsentedAt: Date,
    tutorConsentedAt: Date,
    tutorLocation: positionSchema,
    travelStartedAt: Date,
    arrivedAt: Date,
    travelEndedAt: Date,
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

appointmentLiveLocationSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

export default mongoose.model(
  "AppointmentLiveLocation",
  appointmentLiveLocationSchema
);
