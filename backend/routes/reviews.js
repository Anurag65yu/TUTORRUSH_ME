import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import { HttpError, idParam, pageOptions } from "../utils/http.js";
import express from "express";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import Review from "../models/Review.js";
import Student from "../models/Student.js";
import Tutor from "../models/Tutor.js";

const router = express.Router();

router.get("/mine", requireAuth, async (req, res) => {
  const student = await Student.findOne({ userId: req.user.id });
  if (!student) {
    return res.json({ reviews: [] });
  }
  const reviews = await Review.find({ studentId: student._id })
    .sort({ createdAt: -1 })
    .populate({
      path: "tutorId",
      select: "userId",
      populate: { path: "userId", select: "name" },
    })
    .populate("appointmentId", "scheduledStart")
    .lean();
  res.json({ reviews });
});

router.get("/appointment/:appointmentId", requireAuth, async (req, res) => {
  const student = await Student.findOne({ userId: req.user.id });
  if (!student) {
    throw new HttpError(403, "A student profile is required to read a appointment review.");
  }
  const appointmentId = idParam(req.params.appointmentId);
  const appointment = await Appointment.findOne({
    _id: appointmentId,
    studentId: student._id,
    paymentStatus: "PAID",
  }).select("_id");
  if (!appointment) {
    throw new HttpError(404, "Paid student appointment not found.");
  }
  const review = await Review.findOne({
    appointmentId: appointment._id,
    studentId: student._id,
  }).lean();
  res.json({ review });
});

router.get("/tutors/:tutorId/reviews", async (req, res) => {
  const tutorId = idParam(req.params.tutorId);
  const { page, limit, skip } = pageOptions(req.query);
  const filter = { tutorId };
  const [reviews, total] = await Promise.all([
    Review.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate("studentId", "userId")
      .lean(),
    Review.countDocuments(filter),
  ]);
  res.json({ reviews, page, limit, total });
});

router.post("/", requireAuth, requireVerifiedEmail, async (req, res) => {
  const student = await Student.findOne({ userId: req.user.id });
  if (!student) {
    throw new HttpError(403, "A student profile is required to write a review.");
  }
  const { rating, comment } = req.body || {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new HttpError(400, "rating must be a whole number from 1 to 5.");
  }
  if (
    comment !== undefined &&
    (typeof comment !== "string" || comment.trim().length > 1000)
  ) {
    throw new HttpError(400, "comment must be a string of 1,000 characters or fewer.");
  }
  const appointmentId = idParam(req.body?.appointmentId);
  const dbSession = await mongoose.startSession();
  let review;
  try {
    await dbSession.withTransaction(async () => {
      const appointment = await Appointment.findOne({
        _id: appointmentId,
        studentId: student._id,
        status: "COMPLETED",
        paymentStatus: "PAID",
      }).session(dbSession);
      if (!appointment) {
        throw new HttpError(409, "Reviews are available after your completed appointment has been paid.");
      }

      const [created] = await Review.create([{
        appointmentId: appointment._id,
        studentId: student._id,
        tutorId: appointment.tutorId,
        rating,
        comment: comment?.trim() || "",
      }], { session: dbSession });
      review = created;
      const tutor = await Tutor.findById(appointment.tutorId)
        .select("ratingAverage reviewCount")
        .session(dbSession);
      if (!tutor) {
        throw new HttpError(409, "Tutor profile no longer exists.");
      }
      const reviewCount = Number.isSafeInteger(tutor.reviewCount) &&
        tutor.reviewCount >= 0
        ? tutor.reviewCount
        : 0;
      const ratingAverage = Number.isFinite(tutor.ratingAverage)
        ? tutor.ratingAverage
        : 0;
      const nextReviewCount = reviewCount + 1;
      const nextRatingAverage = Math.round(
        ((ratingAverage * reviewCount + rating) / nextReviewCount) * 100
      ) / 100;
      const update = await Tutor.updateOne(
        {
          _id: appointment.tutorId,
          reviewCount,
          ratingAverage,
        },
        {
          $set: { ratingAverage: nextRatingAverage },
          $inc: { reviewCount: 1 },
        },
        { session: dbSession }
      );
      if (update.modifiedCount !== 1) {
        throw new HttpError(409, "Tutor rating changed; retry your review.");
      }
    });
  } finally {
    await dbSession.endSession();
  }
  res.status(201).json({ review });
});

export default router;
