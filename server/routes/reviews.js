const express = require("express");
const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const Review = require("../models/Review");
const Student = require("../models/Student");
const Tutor = require("../models/Tutor");
const { requireAuth, requireVerifiedEmail } = require("../middleware/auth");
const { HttpError, idParam, pageOptions } = require("../utils/http");

const router = express.Router();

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
  const bookingId = idParam(req.body?.bookingId);
  const booking = await Booking.findOne({
    _id: bookingId,
    studentId: student._id,
    status: "COMPLETED",
  });
  if (!booking) {
    throw new HttpError(409, "Reviews require your completed booking.");
  }

  const dbSession = await mongoose.startSession();
  let review;
  try {
    await dbSession.withTransaction(async () => {
      const [created] = await Review.create([{
        bookingId: booking._id,
        studentId: student._id,
        tutorId: booking.tutorId,
        rating: req.body.rating,
        comment: req.body.comment,
      }], { session: dbSession });
      review = created;
      const update = await Tutor.updateOne(
        { _id: booking.tutorId },
        [{
          $set: {
            ratingAverage: {
              $round: [
                {
                  $divide: [
                    {
                      $add: [
                        {
                          $multiply: [
                            { $ifNull: ["$ratingAverage", 0] },
                            { $ifNull: ["$reviewCount", 0] },
                          ],
                        },
                        req.body.rating,
                      ],
                    },
                    { $add: [{ $ifNull: ["$reviewCount", 0] }, 1] },
                  ],
                },
                2,
              ],
            },
            reviewCount: {
              $add: [{ $ifNull: ["$reviewCount", 0] }, 1],
            },
          },
        }],
        { session: dbSession }
      );
      if (update.matchedCount !== 1) {
        throw new HttpError(409, "Tutor profile no longer exists.");
      }
    });
  } finally {
    await dbSession.endSession();
  }
  res.status(201).json({ review });
});

module.exports = router;
