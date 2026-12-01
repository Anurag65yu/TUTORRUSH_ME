import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import {
  confirmCapturedPayment,
} from "../services/payments.js";
import { razorpayClient, verifyPaymentSignature } from "../services/razorpay.js";
import { HttpError, idParam, pageOptions } from "../utils/http.js";
import express from "express";
import Appointment from "../models/Appointment.js";
import Payment from "../models/Payment.js";
import Student from "../models/Student.js";
import Session from "../models/Session.js";
import Tutor from "../models/Tutor.js";
import mongoose from "mongoose";
import { notify } from "../utils/notifications.js";
import { appointmentCompletionPolicy } from "../services/appointmentLifecycle.js";

const router = express.Router();

router.post(
  "/orders",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { appointmentId, idempotencyKey } = req.body || {};
    if (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.trim().length < 16 ||
      idempotencyKey.trim().length > 128
    ) {
      throw new HttpError(400, "idempotencyKey must be 16 to 128 characters.");
    }
    const student = await Student.findOne({ userId: req.user.id });
    if (!student) {
      throw new HttpError(403, "A student profile is required to pay.");
    }
    const appointment = await Appointment.findOne({
      _id: idParam(appointmentId),
      studentId: student._id,
    });
    if (!appointment) {
      throw new HttpError(404, "Appointment not found.");
    }
    const normalizedKey = idempotencyKey.trim();
    const existing = await Payment.findOne({ idempotencyKey: normalizedKey });
    if (existing) {
      if (
        !existing.payerId.equals(req.user.id) ||
        !existing.appointmentId.equals(appointment._id) ||
        existing.provider !== "RAZORPAY"
      ) {
        throw new HttpError(409, "Idempotency key is already in use.");
      }
      if (existing.status === "SUCCESS") {
        return res.json({
          payment: publicPayment(existing),
          alreadyPaid: true,
        });
      }
      if (appointment.paymentStatus === "PAID") {
        throw new HttpError(409, "This appointment is already paid.");
      }
      if (existing.providerOrderId) {
        return res.json({
          payment: publicPayment(existing),
          order: {
            id: existing.providerOrderId,
            amount: existing.amountPaise,
            currency: existing.currency,
          },
          keyId: process.env.RAZORPAY_KEY_ID,
        });
      }
      throw new HttpError(409, "This idempotent payment request is still processing.");
    }

    if (
      !["SESSION_COMPLETED", "COMPLETED"].includes(appointment.status) ||
      !["PENDING", "FAILED"].includes(appointment.paymentStatus)
    ) {
      throw new HttpError(409, "Payment is available only after an unpaid session has ended.");
    }
    const session = await Session.findOne({
      appointmentId: appointment._id,
      status: "COMPLETED",
    });
    if (!session || !Number.isSafeInteger(session.finalAmountPaise)) {
      throw new HttpError(409, "The completed session does not have a final amount yet.");
    }
    const pendingPayment = await Payment.findOne({
      appointmentId: appointment._id,
      provider: "RAZORPAY",
      status: { $in: ["CREATED", "PENDING"] },
    }).sort({ createdAt: -1 });
    if (pendingPayment) {
      if (pendingPayment.providerOrderId) {
        return res.json({
          payment: publicPayment(pendingPayment),
          order: {
            id: pendingPayment.providerOrderId,
            amount: pendingPayment.amountPaise,
            currency: pendingPayment.currency,
          },
          keyId: process.env.RAZORPAY_KEY_ID,
        });
      }
      throw new HttpError(409, "A Razorpay payment order is still processing; retry with its original idempotency key.");
    }

    let payment;
    try {
      payment = await Payment.create({
        appointmentId: appointment._id,
        payerId: req.user.id,
        provider: "RAZORPAY",
        amountPaise: session.finalAmountPaise,
        currency: appointment.currency,
        status: "CREATED",
        idempotencyKey: normalizedKey,
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const concurrentPayment = await Payment.findOne({
        idempotencyKey: normalizedKey,
      });
      if (
        concurrentPayment &&
        concurrentPayment.payerId.equals(req.user.id) &&
        concurrentPayment.appointmentId.equals(appointment._id) &&
        concurrentPayment.provider === "RAZORPAY" &&
        concurrentPayment.providerOrderId
      ) {
        return res.json({
          payment: publicPayment(concurrentPayment),
          order: {
            id: concurrentPayment.providerOrderId,
            amount: concurrentPayment.amountPaise,
            currency: concurrentPayment.currency,
          },
          keyId: process.env.RAZORPAY_KEY_ID,
        });
      }
      throw new HttpError(409, "This idempotent payment request is still processing.");
    }

    try {
      const order = await razorpayClient().orders.create({
        amount: payment.amountPaise,
        currency: payment.currency,
        receipt: `tr-${payment._id.toString()}`,
        notes: { appointmentId: appointment._id.toString() },
      });
      payment.providerOrderId = order.id;
      payment.status = "PENDING";
      await payment.save();
      res.status(201).json({
        payment: publicPayment(payment),
        order: {
          id: order.id,
          amount: order.amount,
          currency: order.currency,
        },
        keyId: process.env.RAZORPAY_KEY_ID,
      });
    } catch (error) {
      payment.status = "FAILED";
      payment.failureCode = "ORDER_CREATION_FAILED";
      payment.failureMessage = "Payment order could not be created.";
      await payment.save();
      if (error instanceof HttpError) {
        throw error;
      }
      console.error("Razorpay order creation failed:", error);
      throw new HttpError(502, "Payment order could not be created.");
    }
  }
);

router.post(
  "/demo",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { appointmentId, idempotencyKey, outcome } = req.body || {};
    if (
      typeof idempotencyKey !== "string" ||
      idempotencyKey.trim().length < 16 ||
      idempotencyKey.trim().length > 128
    ) {
      throw new HttpError(400, "idempotencyKey must be 16 to 128 characters.");
    }
    if (!["SUCCESS", "FAILURE"].includes(outcome)) {
      throw new HttpError(400, "outcome must be SUCCESS or FAILURE.");
    }
    const student = await Student.findOne({ userId: req.user.id });
    if (!student) throw new HttpError(403, "A student profile is required to pay.");
    const normalizedKey = idempotencyKey.trim();
    const normalizedAppointmentId = idParam(appointmentId);
    const dbSession = await mongoose.startSession();
    let paymentId;
    let alreadyProcessed = false;
    let alreadyPaid = false;
    try {
      await dbSession.withTransaction(async () => {
        const existing = await Payment.findOne({
          idempotencyKey: normalizedKey,
        }).session(dbSession);
        if (existing) {
          if (
            !existing.payerId.equals(req.user.id) ||
            !existing.appointmentId.equals(normalizedAppointmentId) ||
            existing.provider !== "DEMO"
          ) {
            throw new HttpError(409, "Idempotency key is already in use.");
          }
          paymentId = existing._id;
          alreadyProcessed = true;
          return;
        }

        const appointment = await Appointment.findOne({
          _id: normalizedAppointmentId,
          studentId: student._id,
        }).session(dbSession);
        if (!appointment) throw new HttpError(404, "Appointment not found.");
        if (!["SESSION_COMPLETED", "COMPLETED"].includes(appointment.status)) {
          throw new HttpError(409, "Payment is available only after the session ends.");
        }
        const session = await Session.findOne({
          appointmentId: appointment._id,
          status: "COMPLETED",
        }).session(dbSession);
        if (!session || !Number.isSafeInteger(session.finalAmountPaise)) {
          throw new HttpError(409, "The completed session does not have a final amount yet.");
        }

        if (appointment.paymentStatus === "PAID") {
          const successfulPayment = await Payment.findOne({
            appointmentId: appointment._id,
            status: "SUCCESS",
          }).session(dbSession);
          if (!successfulPayment) {
            throw new HttpError(409, "Appointment is marked paid but its payment record is missing.");
          }
          paymentId = successfulPayment._id;
          alreadyPaid = true;
          return;
        }
        if (!["PENDING", "FAILED"].includes(appointment.paymentStatus)) {
          throw new HttpError(409, "This appointment's payment is not eligible for another attempt.");
        }

        const [payment] = await Payment.create(
          [{
            appointmentId: appointment._id,
            payerId: req.user.id,
            provider: "DEMO",
            amountPaise: session.finalAmountPaise,
            currency: appointment.currency,
            status: outcome === "SUCCESS" ? "SUCCESS" : "FAILED",
            idempotencyKey: normalizedKey,
            ...(outcome === "SUCCESS"
              ? { providerPaymentId: `demo_${new mongoose.Types.ObjectId()}` }
              : {
                failureCode: "DEMO_FAILURE",
                failureMessage: "Demo payment was set to fail by the user.",
              }),
          }],
          { session: dbSession }
        );
        paymentId = payment._id;
        const isSuccessful = outcome === "SUCCESS";
        if (isSuccessful) {
          const nextStatus = appointment.status === "SESSION_COMPLETED" &&
            appointmentCompletionPolicy === "PAYMENT_REQUIRED"
            ? "COMPLETED"
            : appointment.status;
          const update = await Appointment.updateOne(
            {
              _id: appointment._id,
              status: { $in: ["SESSION_COMPLETED", "COMPLETED"] },
              paymentStatus: { $ne: "PAID" },
            },
            {
              $set: {
                status: nextStatus,
                paymentStatus: "PAID",
                ...(nextStatus === "COMPLETED"
                  ? { completedAt: session.actualEnd }
                  : {}),
              },
            },
            { session: dbSession }
          );
          if (update.modifiedCount !== 1) {
            throw new HttpError(409, "Appointment payment state changed; retry to refresh.");
          }
        } else {
          const update = await Appointment.updateOne(
            {
              _id: appointment._id,
              status: { $in: ["SESSION_COMPLETED", "COMPLETED"] },
              paymentStatus: { $ne: "PAID" },
            },
            { $set: { paymentStatus: "FAILED" } },
            { session: dbSession }
          );
          if (update.matchedCount !== 1) {
            throw new HttpError(409, "Appointment payment state changed; retry to refresh.");
          }
        }

        const studentProfile = await Student.findById(appointment.studentId)
          .session(dbSession);
        const tutorProfile = await Tutor.findById(appointment.tutorId)
          .session(dbSession);
        if (!studentProfile || !tutorProfile) {
          throw new HttpError(409, "Appointment participant profiles are unavailable.");
        }
        const title = isSuccessful ? "Demo payment successful" : "Demo payment failed";
        const message = isSuccessful
          ? `Demo payment recorded for ₹${(payment.amountPaise / 100).toFixed(2)}. No money was charged.`
          : "The demo payment was simulated as failed. You can retry with a new attempt.";
        await notify({
          userId: studentProfile.userId,
          type: "PAYMENT_EVENT",
          title,
          message,
          relatedEntityType: "PAYMENT",
          relatedEntityId: payment._id,
          session: dbSession,
        });
        await notify({
          userId: tutorProfile.userId,
          type: "PAYMENT_EVENT",
          title: isSuccessful ? "Student demo payment received" : "Student payment failed",
          message: isSuccessful
            ? "The demo payment was recorded. No money was charged."
            : "The student's demo payment attempt failed and may be retried.",
          relatedEntityType: "PAYMENT",
          relatedEntityId: payment._id,
          session: dbSession,
        });
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const concurrentPayment = await Payment.findOne({
        idempotencyKey: normalizedKey,
      });
      if (
        !concurrentPayment ||
        !concurrentPayment.payerId.equals(req.user.id) ||
        !concurrentPayment.appointmentId.equals(normalizedAppointmentId) ||
        concurrentPayment.provider !== "DEMO"
      ) {
        throw new HttpError(409, "Idempotency key is already in use.");
      }
      paymentId = concurrentPayment._id;
      alreadyProcessed = true;
    } finally {
      await dbSession.endSession();
    }
    res.status(alreadyProcessed || alreadyPaid ? 200 : 201).json({
      payment: publicPayment(await Payment.findById(paymentId)),
      alreadyProcessed,
      alreadyPaid,
      demoNotice: "Demo provider only. This action does not charge real money.",
    });
  }
);

router.post(
  "/:id/verify",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const payment = await Payment.findOne({
      _id: idParam(req.params.id),
      payerId: req.user.id,
    });
    if (!payment) {
      throw new HttpError(404, "Payment not found.");
    }
    if (payment.status === "SUCCESS") {
      return res.json({ payment: publicPayment(payment), alreadyVerified: true });
    }
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId,
      razorpay_signature: signature } = req.body || {};
    if (
      orderId !== payment.providerOrderId ||
      typeof paymentId !== "string" ||
      typeof signature !== "string" ||
      !verifyPaymentSignature(orderId, paymentId, signature)
    ) {
      throw new HttpError(400, "Payment signature is invalid.");
    }

    let providerPayment;
    try {
      providerPayment = await razorpayClient().payments.fetch(paymentId);
    } catch (error) {
      console.error("Razorpay payment lookup failed:", error);
      throw new HttpError(502, "Payment status could not be confirmed with the provider.");
    }
    if (
      providerPayment.order_id !== payment.providerOrderId ||
      providerPayment.amount !== payment.amountPaise ||
      providerPayment.currency !== payment.currency ||
      providerPayment.status !== "captured"
    ) {
      throw new HttpError(409, "Provider payment is not captured for the expected amount.");
    }

    const outcome = await confirmCapturedPayment(payment, paymentId);
    const updated = await Payment.findById(payment._id);
    res.status(outcome?.refundPending ? 409 : 200).json({
      payment: publicPayment(updated),
      ...(outcome?.refundPending
        ? { message: "Appointment was no longer eligible; the captured payment is pending admin refund review." }
        : {}),
    });
  }
);

router.get("/", requireAuth, async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const [payments, total] = await Promise.all([
    Payment.find({ payerId: req.user.id })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Payment.countDocuments({ payerId: req.user.id }),
  ]);
  res.json({
    payments: payments.map(publicPayment),
    page,
    limit,
    total,
  });
});

router.get("/:id", requireAuth, async (req, res) => {
  const payment = await Payment.findOne({
    _id: idParam(req.params.id),
    payerId: req.user.id,
  }).lean();
  if (!payment) {
    throw new HttpError(404, "Payment not found.");
  }
  res.json({ payment: publicPayment(payment) });
});

function publicPayment(payment) {
  const value = payment?.toObject ? payment.toObject() : { ...payment };
  delete value.idempotencyKey;
  delete value.failureMessage;
  delete value.refundRequestStartedAt;
  return value;
}

export default router;
