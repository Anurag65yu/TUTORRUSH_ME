import { confirmCapturedPayment } from "../services/payments.js";
import { verifyWebhookSignature } from "../services/razorpay.js";
import mongoose from "mongoose";
import Payment from "../models/Payment.js";
import Appointment from "../models/Appointment.js";
import Notification from "../models/Notification.js";
import Student from "../models/Student.js";
import Tutor from "../models/Tutor.js";

async function handler(req, res, next) {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return res.status(400).json({ error: "Expected raw JSON request body." });
    }
    const signature = req.get("x-razorpay-signature") || "";
    if (!verifyWebhookSignature(req.body, signature)) {
      return res.status(400).json({ error: "Webhook signature is invalid." });
    }

    let event;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.status(400).json({ error: "Webhook body is not valid JSON." });
    }
    const entity = event.payload?.payment?.entity;
    if (event.event === "payment.captured" && entity) {
      const payment = await Payment.findOne({
        providerOrderId: entity.order_id,
        amountPaise: entity.amount,
        currency: entity.currency,
      });
      if (payment) {
        await confirmCapturedPayment(payment, entity.id);
      }
    } else if (event.event === "payment.failed" && entity) {
      const dbSession = await mongoose.startSession();
      try {
        await dbSession.withTransaction(async () => {
          const payment = await Payment.findOne({
            providerOrderId: entity.order_id,
            status: { $in: ["CREATED", "PENDING"] },
          }).session(dbSession);
          if (!payment) return;
          payment.status = "FAILED";
          payment.providerPaymentId = entity.id;
          payment.failureCode = entity.error_code || "PAYMENT_FAILED";
          payment.failureMessage = "Payment was declined by the provider.";
          await payment.save({ session: dbSession });

          const appointment = await Appointment.findById(payment.appointmentId)
            .session(dbSession);
          if (appointment && appointment.paymentStatus !== "PAID") {
            appointment.paymentStatus = "FAILED";
            await appointment.save({ session: dbSession });
          }
          await Notification.create(
            [{
              userId: payment.payerId,
              type: "PAYMENT_EVENT",
              title: "Payment failed",
              message: "The payment for your appointment was not completed.",
              relatedEntityType: "PAYMENT",
              relatedEntityId: payment._id,
            }],
            { session: dbSession }
          );
        });
      } finally {
        await dbSession.endSession();
      }
    } else if (event.event === "refund.processed") {
      const refund = event.payload?.refund?.entity;
      if (refund?.payment_id) {
        const dbSession = await mongoose.startSession();
        try {
          await dbSession.withTransaction(async () => {
            const payment = await Payment.findOne({
              providerPaymentId: refund.payment_id,
              status: "REFUND_PENDING",
            }).session(dbSession);
            if (!payment) return;

            payment.status = "REFUNDED";
            payment.refundId = refund.id;
            payment.refundAmountPaise = refund.amount;
            payment.refundedAt = new Date();
            await payment.save({ session: dbSession });

            const appointment = await Appointment.findById(payment.appointmentId)
              .session(dbSession);
            if (!appointment) return;
            appointment.paymentStatus = "REFUNDED";
            await appointment.save({ session: dbSession });

            const student = await Student.findById(appointment.studentId)
              .session(dbSession);
            const tutor = await Tutor.findById(appointment.tutorId)
              .session(dbSession);
            if (!student || !tutor) {
              throw new Error("Appointment participant profiles are missing.");
            }
            await Notification.create(
              [
                {
                  userId: student.userId,
                  type: "PAYMENT_EVENT",
                  title: "Payment refunded",
                  message: "The payment refund for your cancelled appointment was processed.",
                  relatedEntityType: "PAYMENT",
                  relatedEntityId: payment._id,
                },
                {
                  userId: tutor.userId,
                  type: "PAYMENT_EVENT",
                  title: "Appointment payment refunded",
                  message: "The payment refund for the cancelled appointment was processed.",
                  relatedEntityType: "PAYMENT",
                  relatedEntityId: payment._id,
                },
              ],
              { session: dbSession }
            );
          });
        } finally {
          await dbSession.endSession();
        }
      }
    }
    res.json({ received: true });
  } catch (error) {
    next(error);
  }
}

export default handler;
