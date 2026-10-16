const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const Notification = require("../models/Notification");
const Payment = require("../models/Payment");
const Session = require("../models/Session");
const Student = require("../models/Student");
const Tutor = require("../models/Tutor");
const { razorpayClient } = require("./razorpay");
const { HttpError } = require("../utils/http");

async function confirmCapturedPayment(payment, providerPaymentId) {
  const dbSession = await mongoose.startSession();
  let result;
  try {
    await dbSession.withTransaction(async () => {
      const currentPayment = await Payment.findById(payment._id)
        .session(dbSession);
      if (!currentPayment) {
        throw new HttpError(404, "Payment record not found.");
      }
      if (currentPayment.status === "SUCCESS") {
        result = { alreadyConfirmed: true };
        return;
      }
      if (
        ["REFUND_PENDING", "REFUNDED"].includes(currentPayment.status) &&
        currentPayment.providerPaymentId === providerPaymentId
      ) {
        result = {
          refundPending: currentPayment.status === "REFUND_PENDING",
          payment: currentPayment,
        };
        return;
      }
      if (!["CREATED", "PENDING"].includes(currentPayment.status)) {
        throw new HttpError(409, "Payment is not eligible for confirmation.");
      }

      const booking = await Booking.findById(currentPayment.bookingId)
        .session(dbSession);
      if (
        booking &&
        (
          currentPayment.amountPaise !== booking.amountPaise ||
          currentPayment.currency !== booking.currency
        )
      ) {
        throw new HttpError(409, "Payment amount or currency does not match booking.");
      }

      currentPayment.providerPaymentId = providerPaymentId;
      currentPayment.providerSignatureVerified = true;
      currentPayment.verifiedAt = new Date();
      if (!booking || booking.status !== "ACCEPTED") {
        currentPayment.status = "REFUND_PENDING";
        await currentPayment.save({ session: dbSession });
        if (booking) {
          booking.paymentStatus = "REFUND_PENDING";
          await booking.save({ session: dbSession });
        }
        result = { refundPending: true, payment: currentPayment };
        return;
      }

      currentPayment.status = "SUCCESS";
      await currentPayment.save({ session: dbSession });

      const createdSession = await Session.create(
        [{
          bookingId: booking._id,
          studentId: booking.studentId,
          tutorId: booking.tutorId,
          teachingMode: booking.teachingMode,
          scheduledStart: booking.scheduledStart,
          scheduledEnd: booking.scheduledEnd,
          location: booking.location
            ? {
              city: booking.location.city,
              state: booking.location.state,
              country: booking.location.country,
              address: booking.location.address,
            }
            : undefined,
        }],
        { session: dbSession }
      );
      booking.status = "CONFIRMED";
      booking.paymentStatus = "PAID";
      booking.confirmedAt = new Date();
      booking.sessionId = createdSession[0]._id;
      await booking.save({ session: dbSession });

      const student = await Student.findById(booking.studentId).session(dbSession);
      const tutor = await Tutor.findById(booking.tutorId).session(dbSession);
      if (!student || !tutor) {
        throw new HttpError(409, "Booking participant profiles are missing.");
      }
      await Notification.create(
        [
          {
            userId: student.userId,
            type: "BOOKING_CONFIRMED",
            title: "Booking confirmed",
            message: "Payment was verified and your tutoring session is confirmed.",
            relatedEntityType: "BOOKING",
            relatedEntityId: booking._id,
          },
          {
            userId: tutor.userId,
            type: "BOOKING_CONFIRMED",
            title: "Booking confirmed",
            message: "The student completed payment for the tutoring session.",
            relatedEntityType: "BOOKING",
            relatedEntityId: booking._id,
          },
        ],
        { session: dbSession }
      );
      result = { alreadyConfirmed: false, booking, session: createdSession[0] };
    });
  } finally {
    await dbSession.endSession();
  }
  return result;
}

async function startRefund(payment, refundAmountPaise = payment.amountPaise) {
  if (payment.refundId) {
    return { id: payment.refundId, status: "pending" };
  }
  if (
    !Number.isSafeInteger(refundAmountPaise) ||
    refundAmountPaise < 1 ||
    refundAmountPaise > payment.amountPaise
  ) {
    throw new HttpError(
      400,
      "Refund amount must be a positive integer not exceeding the captured payment."
    );
  }
  if (!payment.providerPaymentId) {
    throw new HttpError(
      409,
      "A refund cannot be started because the captured payment reference is missing."
    );
  }
  const reservationTime = new Date();
  const reservedPayment = await Payment.findOneAndUpdate(
    {
      _id: payment._id,
      status: "REFUND_PENDING",
      refundId: { $exists: false },
      refundRequestStartedAt: { $exists: false },
    },
    { $set: { refundRequestStartedAt: reservationTime } },
    { new: true }
  );
  if (!reservedPayment) {
    const currentPayment = await Payment.findById(payment._id);
    if (currentPayment?.refundId) {
      return { id: currentPayment.refundId, status: "pending" };
    }
    throw new HttpError(409, "A refund request is already being submitted.");
  }

  let refund;
  try {
    refund = await razorpayClient().payments.refund(
      reservedPayment.providerPaymentId,
      {
        amount: refundAmountPaise,
        notes: { bookingId: reservedPayment.bookingId.toString() },
      }
    );
  } catch (error) {
    await Payment.updateOne(
      { _id: reservedPayment._id, refundRequestStartedAt: reservationTime },
      { $unset: { refundRequestStartedAt: 1 } }
    );
    console.error("Razorpay refund request failed:", error);
    if (error instanceof HttpError) {
      throw error;
    }
    throw new HttpError(502, "The refund request could not be submitted.");
  }
  const updatedPayment = await Payment.findOneAndUpdate(
    {
      _id: reservedPayment._id,
      status: "REFUND_PENDING",
    },
    {
      $set: {
        refundId: refund.id,
        refundAmountPaise,
      },
      $unset: { refundRequestStartedAt: 1 },
    },
    { new: true }
  );
  if (!updatedPayment) {
    const currentPayment = await Payment.findById(reservedPayment._id);
    if (currentPayment?.refundId === refund.id) {
      return refund;
    }
    throw new HttpError(409, "Payment state changed while submitting the refund.");
  }
  return refund;
}

module.exports = { confirmCapturedPayment, startRefund };
