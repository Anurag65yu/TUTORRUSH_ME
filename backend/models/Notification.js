
const mongoose = require("mongoose");

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    type: {
      type: String,
      enum: [
        "BOOKING_REQUEST",
        "BOOKING_ACCEPTED",
        "BOOKING_REJECTED",
        "BOOKING_CONFIRMED",
        "BOOKING_CANCELLED",
        "SESSION_EVENT",
        "PAYMENT_EVENT",
        "TUTOR_VERIFICATION",
        "SYSTEM",
      ],
      required: true,
    },

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 150,
    },

    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },

    relatedEntityType: {
      type: String,
      enum: [
        "BOOKING",
        "PAYMENT",
        "SESSION",
        "TUTOR",
        "REQUIREMENT",
        "SYSTEM",
      ],
    },

    relatedEntityId: {
      type: mongoose.Schema.Types.ObjectId,
    },

    isRead: {
      type: Boolean,
      default: false,
      required: true,
    },

    readAt: Date,
  },
  {
    timestamps: true,
  }
);

notificationSchema.index({
  userId: 1,
  isRead: 1,
  createdAt: -1,
});

module.exports = mongoose.model(
  "Notification",
  notificationSchema
);
