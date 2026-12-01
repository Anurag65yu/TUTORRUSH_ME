import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import {
  HttpError,
  pageOptions,
} from "../utils/http.js";
import { notify } from "../utils/notifications.js";
import {
  decryptPayoutDetails,
  encryptPayoutDetails,
  validatePayoutDetails,
} from "../services/payoutDetails.js";
import { summarizeTutorEarnings } from "../services/payoutLedger.js";
import express from "express";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import Payment from "../models/Payment.js";
import Tutor from "../models/Tutor.js";
import User from "../models/User.js";
import WithdrawalRequest from "../models/WithdrawalRequest.js";

const router = express.Router();

function tutorPaymentPipeline(tutorId) {
  return [
    {
      $match: {
        provider: { $in: ["RAZORPAY", "DEMO"] },
        status: "SUCCESS",
      },
    },
    {
      $lookup: {
        from: Appointment.collection.name,
        localField: "appointmentId",
        foreignField: "_id",
        as: "appointment",
      },
    },
    { $unwind: "$appointment" },
    { $match: { "appointment.tutorId": tutorId } },
  ];
}

async function getEarningsTotals(tutorId, dbSession) {
  const paymentAggregate = Payment.aggregate([
    ...tutorPaymentPipeline(tutorId),
    {
      $group: {
        _id: "$provider",
        amountPaise: { $sum: "$amountPaise" },
        paymentCount: { $sum: 1 },
      },
    },
  ]);
  const withdrawalAggregate = WithdrawalRequest.aggregate([
    { $match: { tutorId } },
    {
      $group: {
        _id: "$status",
        amountPaise: { $sum: "$amountPaise" },
        count: { $sum: 1 },
      },
    },
  ]);
  if (dbSession) {
    paymentAggregate.session(dbSession);
    withdrawalAggregate.session(dbSession);
  }
  const [paymentRows, withdrawalRows] = await Promise.all([
    paymentAggregate,
    withdrawalAggregate,
  ]);
  const paymentTotals = Object.fromEntries(
    paymentRows.map(row => [row._id, row])
  );
  const realPayments = paymentTotals.RAZORPAY;
  const simulatedPayments = paymentTotals.DEMO;
  return summarizeTutorEarnings(
    realPayments?.amountPaise || 0,
    withdrawalRows,
    realPayments?.paymentCount || 0,
    simulatedPayments?.amountPaise || 0,
    simulatedPayments?.paymentCount || 0
  );
}

function publicWithdrawal(request) {
  return {
    id: request._id,
    amountPaise: request.amountPaise,
    payoutMethod: request.payoutMethod,
    destinationLabel: request.destinationLabel,
    status: request.status,
    adminNote: request.adminNote,
    payoutReference: request.payoutReference,
    createdAt: request.createdAt,
    reviewedAt: request.reviewedAt,
    paidAt: request.paidAt,
  };
}

router.get("/earnings", requireAuth, async (req, res) => {
  const tutor = await Tutor.findOne({ userId: req.user.id }).select("_id");
  if (!tutor) {
    throw new HttpError(403, "A tutor profile is required to view earnings.");
  }
  const { page, limit, skip } = pageOptions(req.query);
  const [totals, payments, paymentTotal, withdrawals, withdrawalTotal] =
    await Promise.all([
      getEarningsTotals(tutor._id),
      Payment.aggregate([
        ...tutorPaymentPipeline(tutor._id),
        { $sort: { verifiedAt: -1, createdAt: -1 } },
        { $skip: skip },
        { $limit: limit },
        {
          $project: {
            _id: 1,
            appointmentId: 1,
            providerPaymentId: 1,
            provider: 1,
            amountPaise: 1,
            currency: 1,
            verifiedAt: 1,
            createdAt: 1,
            "appointment.scheduledStart": 1,
          },
        },
      ]),
      Payment.aggregate([
        ...tutorPaymentPipeline(tutor._id),
        { $count: "total" },
      ]),
      WithdrawalRequest.find({ tutorId: tutor._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WithdrawalRequest.countDocuments({ tutorId: tutor._id }),
    ]);

  res.json({
    totals,
    transactions: payments.map(payment => ({
      id: payment._id,
      appointmentId: payment.appointmentId,
      providerPaymentId: payment.providerPaymentId,
      provider: payment.provider,
      amountPaise: payment.amountPaise,
      currency: payment.currency,
      sessionScheduledStart: payment.appointment.scheduledStart,
      paidAt: payment.verifiedAt || payment.createdAt,
    })),
    transactionPage: { page, limit, total: paymentTotal[0]?.total || 0 },
    withdrawals: withdrawals.map(publicWithdrawal),
    withdrawalPage: { page, limit, total: withdrawalTotal },
  });
});

router.post(
  "/withdrawals",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { amountPaise, payoutMethod, payoutDetails } = req.body || {};
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 1) {
      throw new HttpError(400, "amountPaise must be a positive integer.");
    }
    const { normalized, destinationLabel } = validatePayoutDetails(
      payoutMethod,
      payoutDetails
    );
    const encryptedDetails = encryptPayoutDetails(normalized);
    const dbSession = await mongoose.startSession();
    let withdrawal;
    try {
      await dbSession.withTransaction(async () => {
        const tutor = await Tutor.findOne({
          userId: req.user.id,
          verificationStatus: "APPROVED",
          profileStatus: "ACTIVE",
        }).session(dbSession);
        if (!tutor) {
          throw new HttpError(403, "Only approved tutors can request withdrawals.");
        }
        const lock = await Tutor.updateOne(
          { _id: tutor._id },
          { $inc: { payoutLockVersion: 1 } },
          { session: dbSession }
        );
        if (lock.matchedCount !== 1) {
          throw new HttpError(409, "Tutor profile changed; refresh and retry.");
        }
        const totals = await getEarningsTotals(tutor._id, dbSession);
        if (amountPaise > totals.availablePaise) {
          throw new HttpError(409, "Withdrawal amount exceeds your available earnings.");
        }
        const [created] = await WithdrawalRequest.create([{
          tutorId: tutor._id,
          amountPaise,
          payoutMethod,
          destinationLabel,
          ...encryptedDetails,
        }], { session: dbSession });
        withdrawal = created;
        const admins = await User.find({
          roles: "ADMIN",
          accountStatus: "ACTIVE",
        }).select("_id").session(dbSession);
        await Promise.all(admins.map(admin => notify({
          userId: admin._id,
          type: "PAYMENT_EVENT",
          title: "Tutor withdrawal requested",
          message: "A tutor has submitted an earnings withdrawal request for review.",
          relatedEntityType: "PAYMENT",
          relatedEntityId: withdrawal._id,
          session: dbSession,
        })));
      });
    } finally {
      await dbSession.endSession();
    }
    res.status(201).json({ withdrawal: publicWithdrawal(withdrawal) });
  }
);

export default router;
