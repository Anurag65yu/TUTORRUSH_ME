import { razorpayClient } from "./razorpay.js";
import { HttpError } from "../utils/http.js";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import Notification from "../models/Notification.js";
import Payment from "../models/Payment.js";
import Session from "../models/Session.js";
import Student from "../models/Student.js";
import Tutor from "../models/Tutor.js";
import {
  appointmentCompletionPolicy,
} from "./appointmentLifecycle.js";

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

      const appointment = await Appointment.findById(currentPayment.appointmentId)
        .session(dbSession);
      const session = appointment
        ? await Session.findOne({ appointmentId: appointment._id }).session(dbSession)
        : null;
      if (
        !appointment ||
        !session ||
        session.status !== "COMPLETED" ||
        !Number.isSafeInteger(session.finalAmountPaise) ||
        currentPayment.amountPaise !== session.finalAmountPaise ||
        currentPayment.currency !== appointment.currency
      ) {
        throw new HttpError(409, "Payment amount or currency does not match the completed session.");
      }

      currentPayment.providerPaymentId = providerPaymentId;
      currentPayment.providerSignatureVerified = true;
      currentPayment.verifiedAt = new Date();
      if (
        !["SESSION_COMPLETED", "COMPLETED"].includes(appointment.status) ||
        appointment.paymentStatus === "PAID"
      ) {
        currentPayment.status = "REFUND_PENDING";
        await currentPayment.save({ session: dbSession });
        if (appointment.paymentStatus !== "PAID") {
          appointment.paymentStatus = "REFUND_PENDING";
          await appointment.save({ session: dbSession });
        }
        result = { refundPending: true, payment: currentPayment };
        return;
      }

      currentPayment.status = "SUCCESS";
      await currentPayment.save({ session: dbSession });
      appointment.status = appointment.status === "SESSION_COMPLETED"
        ? "COMPLETED"
        : appointment.status;
      appointment.paymentStatus = "PAID";
      if (appointment.status === "COMPLETED" && appointmentCompletionPolicy === "PAYMENT_REQUIRED") {
        appointment.completedAt = session.actualEnd;
      }
      await appointment.save({ session: dbSession });

      const student = await Student.findById(appointment.studentId).session(dbSession);
      const tutor = await Tutor.findById(appointment.tutorId).session(dbSession);
      if (!student || !tutor) {
        throw new HttpError(409, "Appointment participant profiles are missing.");
      }
      await Notification.create(
        [
          {
            userId: student.userId,
            type: "APPOINTMENT_CONFIRMED",
            title: "Session payment received",
            message: "Payment was verified. Your completed tutoring session is now paid.",
            relatedEntityType: "APPOINTMENT",
            relatedEntityId: appointment._id,
          },
          {
            userId: tutor.userId,
            type: "APPOINTMENT_CONFIRMED",
            title: "Student payment received",
            message: "The student paid the final tutoring session amount.",
            relatedEntityType: "APPOINTMENT",
            relatedEntityId: appointment._id,
          },
        ],
        { session: dbSession }
      );
      result = { alreadyConfirmed: false, appointment, session };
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
        notes: { appointmentId: reservedPayment.appointmentId.toString() },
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

export { confirmCapturedPayment, startRefund };
