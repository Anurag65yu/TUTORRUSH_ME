const express = require("express");
const Tutor = require("../models/Tutor");
const User = require("../models/User");
const Payment = require("../models/Payment");
const { requireAuth, requireRoles } = require("../middleware/auth");
const { notify } = require("../utils/notifications");
const { HttpError, idParam, pageOptions } = require("../utils/http");
const { startRefund } = require("../services/payments");

const router = express.Router();
router.use(requireAuth, requireRoles("ADMIN"));

router.get("/tutors/pending", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const filter = { verificationStatus: "PENDING" };
  const [tutors, total] = await Promise.all([
    Tutor.find(filter)
      .populate("userId", "name email")
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: 1 })
      .lean(),
    Tutor.countDocuments(filter),
  ]);
  res.json({ tutors, page, limit, total });
});

router.patch("/tutors/:id/verification", async (req, res) => {
  const { status, rejectionReason } = req.body || {};
  if (!["APPROVED", "REJECTED"].includes(status)) {
    throw new HttpError(400, "status must be APPROVED or REJECTED.");
  }
  if (
    status === "REJECTED" &&
    (typeof rejectionReason !== "string" || !rejectionReason.trim())
  ) {
    throw new HttpError(400, "rejectionReason is required when rejecting a tutor.");
  }
  const tutor = await Tutor.findById(idParam(req.params.id));
  if (!tutor) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  tutor.verificationStatus = status;
  tutor.reviewedBy = req.user.id;
  tutor.reviewedAt = new Date();
  tutor.rejectionReason = status === "REJECTED"
    ? rejectionReason.trim().slice(0, 1000)
    : undefined;
  await tutor.save();
  await notify({
    userId: tutor.userId,
    type: "TUTOR_VERIFICATION",
    title: status === "APPROVED" ? "Tutor profile approved" : "Tutor profile update",
    message: status === "APPROVED"
      ? "Your tutor profile was approved."
      : "Your tutor profile was not approved. Review the feedback and update your profile.",
    relatedEntityType: "TUTOR",
    relatedEntityId: tutor._id,
  });
  res.json({
    tutor: {
      id: tutor._id,
      verificationStatus: tutor.verificationStatus,
      profileStatus: tutor.profileStatus,
      reviewedAt: tutor.reviewedAt,
      rejectionReason: tutor.rejectionReason,
    },
  });
});

router.patch("/tutors/:id/profile-status", async (req, res) => {
  const { profileStatus } = req.body || {};
  if (!["DRAFT", "ACTIVE", "INACTIVE"].includes(profileStatus)) {
    throw new HttpError(400, "Invalid profileStatus.");
  }
  const tutor = await Tutor.findById(idParam(req.params.id));
  if (!tutor) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  if (profileStatus === "ACTIVE" && tutor.verificationStatus !== "APPROVED") {
    throw new HttpError(409, "Only approved tutors may be activated.");
  }
  tutor.profileStatus = profileStatus;
  await tutor.save();
  res.json({ tutor });
});

router.patch("/users/:id/account-status", async (req, res) => {
  const { accountStatus } = req.body || {};
  if (!["ACTIVE", "SUSPENDED", "DEACTIVATED"].includes(accountStatus)) {
    throw new HttpError(400, "Invalid accountStatus.");
  }
  const user = await User.findByIdAndUpdate(
    idParam(req.params.id),
    { $set: { accountStatus } },
    { new: true, runValidators: true }
  );
  if (!user) {
    throw new HttpError(404, "User not found.");
  }
  res.json({
    user: {
      id: user._id,
      accountStatus: user.accountStatus,
    },
  });
});

router.get("/payments/refunds/pending", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const filter = { status: "REFUND_PENDING" };
  const [records, total] = await Promise.all([
    Payment.find(filter)
      .sort({ updatedAt: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Payment.countDocuments(filter),
  ]);
  const payments = records.map(record => ({
    id: record._id,
    bookingId: record.bookingId,
    payerId: record.payerId,
    amountPaise: record.amountPaise,
    refundAmountPaise: record.refundAmountPaise,
    refundId: record.refundId,
    refundRequestStartedAt: record.refundRequestStartedAt,
    createdAt: record.createdAt,
  }));
  res.json({ payments, page, limit, total });
});

router.post("/payments/:id/refund", async (req, res) => {
  const payment = await Payment.findOne({
    _id: idParam(req.params.id),
    status: "REFUND_PENDING",
  });
  if (!payment) {
    throw new HttpError(404, "Pending refund not found.");
  }
  if (payment.refundId) {
    return res.json({
      paymentId: payment._id,
      refundId: payment.refundId,
      refundAmountPaise: payment.refundAmountPaise,
      status: payment.status,
    });
  }
  const amountPaise = req.body?.amountPaise;
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 1) {
    throw new HttpError(400, "amountPaise must be a positive integer.");
  }
  const refund = await startRefund(payment, amountPaise);
  res.status(202).json({
    paymentId: payment._id,
    refundId: refund.id,
    refundAmountPaise: amountPaise,
    status: payment.status,
  });
});

module.exports = router;
