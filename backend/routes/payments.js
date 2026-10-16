const express = require("express");
const Booking = require("../models/Booking");
const Payment = require("../models/Payment");
const Student = require("../models/Student");
const { requireAuth, requireVerifiedEmail } = require("../middleware/auth");
const {
  confirmCapturedPayment,
} = require("../services/payments");
const { razorpayClient, verifyPaymentSignature } = require("../services/razorpay");
const { HttpError, idParam, pageOptions } = require("../utils/http");

const router = express.Router();

router.post(
  "/orders",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { bookingId, idempotencyKey } = req.body || {};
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
    const booking = await Booking.findOne({
      _id: idParam(bookingId),
      studentId: student._id,
    });
    if (!booking) {
      throw new HttpError(404, "Booking not found.");
    }
    if (booking.status !== "ACCEPTED" || booking.paymentStatus === "PAID") {
      throw new HttpError(409, "Only accepted, unpaid bookings can be paid.");
    }

    const normalizedKey = idempotencyKey.trim();
    const existing = await Payment.findOne({ idempotencyKey: normalizedKey });
    if (existing) {
      if (
        !existing.payerId.equals(req.user.id) ||
        !existing.bookingId.equals(booking._id)
      ) {
        throw new HttpError(409, "Idempotency key is already in use.");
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

    const payment = await Payment.create({
      bookingId: booking._id,
      payerId: req.user.id,
      provider: "RAZORPAY",
      amountPaise: booking.amountPaise,
      currency: booking.currency,
      status: "CREATED",
      idempotencyKey: normalizedKey,
    });

    try {
      const order = await razorpayClient().orders.create({
        amount: payment.amountPaise,
        currency: payment.currency,
        receipt: `tr-${payment._id.toString()}`,
        notes: { bookingId: booking._id.toString() },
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
        ? { message: "Booking was no longer eligible; the captured payment is pending admin refund review." }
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

module.exports = router;
