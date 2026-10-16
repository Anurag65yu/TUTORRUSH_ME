const express = require("express");
const mongoose = require("mongoose");
const Student = require("../models/Student");
const Tutor = require("../models/Tutor");
const Booking = require("../models/Booking");
const LearningRequirement = require("../models/LearningRequirement");
const Payment = require("../models/Payment");
const Session = require("../models/Session");
const { requireAuth, requireVerifiedEmail } = require("../middleware/auth");
const { notify } = require("../utils/notifications");
const {
  HttpError,
  idParam,
  pageOptions,
  parseISODateTime,
} = require("../utils/http");

const router = express.Router();
const ACTIVE_BOOKING_STATES = [
  "PENDING",
  "ACCEPTED",
  "CONFIRMED",
  "IN_PROGRESS",
];

function timeInZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    dayOfWeek: days[values.weekday],
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

function matchesWeeklyAvailability(tutor, start, end) {
  const slots = tutor.availability?.weeklySlots || [];
  if (slots.length === 0) return false;
  const timeZone = tutor.availability.timeZone;
  if (!timeZone) {
    return false;
  }
  const startLocal = timeInZone(start, timeZone);
  const endLocal = timeInZone(end, timeZone);
  if (startLocal.dayOfWeek !== endLocal.dayOfWeek || endLocal.minute <= startLocal.minute) {
    return false;
  }
  return slots.some(slot =>
    slot.dayOfWeek === startLocal.dayOfWeek &&
    slot.startTime <= `${String(Math.floor(startLocal.minute / 60)).padStart(2, "0")}:${String(startLocal.minute % 60).padStart(2, "0")}` &&
    slot.endTime >= `${String(Math.floor(endLocal.minute / 60)).padStart(2, "0")}:${String(endLocal.minute % 60).padStart(2, "0")}`
  );
}

async function getParticipantProfiles(userId) {
  const [student, tutor] = await Promise.all([
    Student.findOne({ userId }),
    Tutor.findOne({ userId }),
  ]);
  return { student, tutor };
}

function participantFilter(student, tutor) {
  const participants = [];
  if (student) participants.push({ studentId: student._id });
  if (tutor) participants.push({ tutorId: tutor._id });
  return participants.length ? { $or: participants } : { _id: null };
}

function tutorTeachesRequirement(tutor, requirement) {
  return tutor.expertise.some(item =>
    item.subjectId.equals(requirement.subjectId) &&
    (
      requirement.topicId
        ? item.topicIds.some(topicId => topicId.equals(requirement.topicId))
        : item.customTopics.some(topic =>
          topic.toLowerCase() === requirement.customTopic.toLowerCase()
        )
    )
  );
}

router.post("/", requireAuth, requireVerifiedEmail, async (req, res) => {
  const { student } = await getParticipantProfiles(req.user.id);
  if (!student) {
    throw new HttpError(409, "Create a student profile before booking a tutor.");
  }

  const { tutorId, requirementId, scheduledStart, teachingMode, location } =
    req.body || {};
  const tutor = await Tutor.findOne({
    _id: idParam(tutorId),
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
  });
  const requirement = await LearningRequirement.findOne({
    _id: idParam(requirementId),
    studentId: student._id,
    status: { $in: ["ACTIVE", "MATCHED"] },
  });
  if (!tutor || !requirement) {
    throw new HttpError(404, "Eligible tutor or active requirement not found.");
  }
  if (!["ONLINE", "OFFLINE"].includes(teachingMode)) {
    throw new HttpError(400, "teachingMode must be ONLINE or OFFLINE.");
  }
  if (
    requirement.teachingMode !== "EITHER" &&
    requirement.teachingMode !== teachingMode
  ) {
    throw new HttpError(400, "Selected teaching mode conflicts with the requirement.");
  }
  if (!tutor.teachingModes.includes(teachingMode)) {
    throw new HttpError(400, "Tutor does not offer the selected teaching mode.");
  }
  if (
    teachingMode === "OFFLINE" &&
    (typeof location?.city !== "string" || !location.city.trim())
  ) {
    throw new HttpError(400, "A city is required for offline bookings.");
  }
  if (!tutorTeachesRequirement(tutor, requirement)) {
    throw new HttpError(400, "Tutor does not teach the requested topic.");
  }

  const start = parseISODateTime(scheduledStart, "scheduledStart");
  if (start <= new Date()) {
    throw new HttpError(400, "scheduledStart must be a future date.");
  }
  const durationMinutes = requirement.durationMinutes;
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  if (
    requirement.preferredTimeSlots.length &&
    !requirement.preferredTimeSlots.some(slot =>
      slot.startAt <= start && slot.endAt >= end
    )
  ) {
    throw new HttpError(400, "The requested time is outside the student's preferred windows.");
  }
  if (
    teachingMode === "OFFLINE" &&
    requirement.location?.city &&
    requirement.location.city.toLowerCase() !== location.city.trim().toLowerCase()
  ) {
    throw new HttpError(400, "Offline booking city must match the requirement.");
  }
  if (
    teachingMode === "OFFLINE" &&
    requirement.location?.city &&
    tutor.location?.city &&
    requirement.location.city.toLowerCase() !== tutor.location.city.toLowerCase()
  ) {
    throw new HttpError(400, "Tutor does not serve the requested city.");
  }
  if (!matchesWeeklyAvailability(tutor, start, end)) {
    throw new HttpError(409, "The requested time is outside tutor availability.");
  }
  const hourlyRatePaise = tutor.pricing.hourlyRatePaise;
  const amountPaise = Math.max(
    1,
    Math.round((hourlyRatePaise * durationMinutes) / 60)
  );
  if (!Number.isSafeInteger(amountPaise)) {
    throw new HttpError(400, "Calculated booking amount exceeds the supported range.");
  }
  if (amountPaise > requirement.budget.maxAmountPaise) {
    throw new HttpError(400, "Tutor's calculated price exceeds the requirement budget.");
  }

  const dbSession = await mongoose.startSession();
  let booking;
  let agreedRatePaise = hourlyRatePaise;
  let agreedAmountPaise = amountPaise;
  try {
    await dbSession.withTransaction(async () => {
      const studentLock = await Student.updateOne(
        { _id: student._id },
        { $inc: { bookingLockVersion: 1 } },
        { session: dbSession }
      );
      const tutorLock = await Tutor.updateOne(
        {
          _id: tutor._id,
          verificationStatus: "APPROVED",
          profileStatus: "ACTIVE",
        },
        { $inc: { bookingLockVersion: 1 } },
        { session: dbSession }
      );
      if (studentLock.matchedCount !== 1 || tutorLock.matchedCount !== 1) {
        throw new HttpError(409, "The student or tutor profile is no longer eligible.");
      }
      const currentTutor = await Tutor.findById(tutor._id).session(dbSession);
      if (
        !currentTutor ||
        !currentTutor.teachingModes.includes(teachingMode) ||
        !tutorTeachesRequirement(currentTutor, requirement)
      ) {
        throw new HttpError(409, "Tutor eligibility changed before booking.");
      }
      if (!matchesWeeklyAvailability(currentTutor, start, end)) {
        throw new HttpError(409, "Tutor availability changed before booking.");
      }
      agreedRatePaise = currentTutor.pricing.hourlyRatePaise;
      agreedAmountPaise = Math.max(
        1,
        Math.round((agreedRatePaise * durationMinutes) / 60)
      );
      if (
        !Number.isSafeInteger(agreedAmountPaise) ||
        agreedAmountPaise > requirement.budget.maxAmountPaise
      ) {
        throw new HttpError(409, "Tutor price changed beyond the requirement budget.");
      }
      const conflict = await Booking.exists({
        status: { $in: ACTIVE_BOOKING_STATES },
        scheduledStart: { $lt: end },
        scheduledEnd: { $gt: start },
        $or: [
          { tutorId: tutor._id },
          { studentId: student._id },
        ],
      }).session(dbSession);
      if (conflict) {
        throw new HttpError(409, "This time overlaps another active booking.");
      }

      const currentRequirement = await LearningRequirement.findOneAndUpdate(
        {
          _id: requirement._id,
          status: { $in: ["ACTIVE", "MATCHED"] },
        },
        { $set: { status: "MATCHED" } },
        { new: true, session: dbSession }
      );
      if (!currentRequirement) {
        throw new HttpError(409, "The learning requirement is no longer bookable.");
      }
      if (
        currentRequirement.durationMinutes !== durationMinutes ||
        (currentRequirement.teachingMode !== "EITHER" &&
          currentRequirement.teachingMode !== teachingMode) ||
        !tutorTeachesRequirement(currentTutor, currentRequirement) ||
        agreedAmountPaise > currentRequirement.budget.maxAmountPaise ||
        (teachingMode === "OFFLINE" &&
          currentRequirement.location?.city &&
          currentRequirement.location.city.toLowerCase() !==
            location.city.trim().toLowerCase()) ||
        (teachingMode === "OFFLINE" &&
          currentTutor.location?.city &&
          currentRequirement.location?.city &&
          currentTutor.location.city.toLowerCase() !==
            currentRequirement.location.city.toLowerCase()) ||
        (currentRequirement.preferredTimeSlots.length &&
          !currentRequirement.preferredTimeSlots.some(slot =>
            slot.startAt <= start && slot.endAt >= end
          ))
      ) {
        throw new HttpError(409, "Requirement changed before booking.");
      }

      const created = await Booking.create([{
        studentId: student._id,
        tutorId: tutor._id,
        requirementId: requirement._id,
        scheduledStart: start,
        scheduledEnd: end,
        durationMinutes,
        teachingMode,
        location: teachingMode === "OFFLINE" ? location : undefined,
        hourlyRatePaise: agreedRatePaise,
        amountPaise: agreedAmountPaise,
        currency: "INR",
      }], { session: dbSession });
      booking = created[0];
      await notify({
        userId: tutor.userId,
        type: "BOOKING_REQUEST",
        title: "New tutoring request",
        message: "A student has requested a tutoring session.",
        relatedEntityType: "BOOKING",
        relatedEntityId: booking._id,
        session: dbSession,
      });
    });
  } finally {
    await dbSession.endSession();
  }
  res.status(201).json({ booking });
});

router.get("/", requireAuth, async (req, res) => {
  const { student, tutor } = await getParticipantProfiles(req.user.id);
  const { page, limit, skip } = pageOptions(req.query);
  const filter = participantFilter(student, tutor);
  if (req.query.status) {
    if (![
      "PENDING", "ACCEPTED", "CONFIRMED", "IN_PROGRESS",
      "COMPLETED", "REJECTED", "CANCELLED",
    ].includes(req.query.status)) {
      throw new HttpError(400, "Invalid booking status.");
    }
    filter.status = req.query.status;
  }
  const [bookings, total] = await Promise.all([
    Booking.find(filter)
      .sort({ scheduledStart: -1 })
      .skip(skip)
      .limit(limit)
      .populate("studentId", "location.city")
      .populate({
        path: "tutorId",
        select: "userId",
        populate: { path: "userId", select: "name" },
      })
      .lean(),
    Booking.countDocuments(filter),
  ]);
  res.json({ bookings, page, limit, total });
});

router.get("/:id", requireAuth, async (req, res) => {
  const { student, tutor } = await getParticipantProfiles(req.user.id);
  const filter = { _id: idParam(req.params.id), ...participantFilter(student, tutor) };
  const booking = await Booking.findOne(filter)
    .populate("requirementId")
    .lean();
  if (!booking) {
    throw new HttpError(404, "Booking not found.");
  }
  const session = await Session.findOne({ bookingId: booking._id })
    .select("-meetingReference")
    .lean();
  res.json({ booking, session });
});

router.post("/:id/accept", requireAuth, requireVerifiedEmail, async (req, res) => {
  const { tutor } = await getParticipantProfiles(req.user.id);
  if (!tutor) {
    throw new HttpError(403, "Only the assigned tutor can accept a booking.");
  }
  const booking = await Booking.findOne({
    _id: idParam(req.params.id),
    tutorId: tutor._id,
  });
  if (!booking) {
    throw new HttpError(404, "Booking not found.");
  }
  if (booking.status !== "PENDING") {
    throw new HttpError(409, "Only pending bookings can be accepted.");
  }
  booking.status = "ACCEPTED";
  await booking.save();
  const student = await Student.findById(booking.studentId);
  await notify({
    userId: student.userId,
    type: "BOOKING_ACCEPTED",
    title: "Tutor accepted your request",
    message: "Your booking request was accepted. Complete payment to confirm it.",
    relatedEntityType: "BOOKING",
    relatedEntityId: booking._id,
  });
  res.json({ booking });
});

router.post("/:id/reject", requireAuth, async (req, res) => {
  const { tutor } = await getParticipantProfiles(req.user.id);
  if (!tutor) {
    throw new HttpError(403, "Only the assigned tutor can reject a booking.");
  }
  const booking = await Booking.findOne({
    _id: idParam(req.params.id),
    tutorId: tutor._id,
    status: "PENDING",
  });
  if (!booking) {
    throw new HttpError(404, "Pending booking not found.");
  }
  booking.status = "REJECTED";
  await booking.save();
  const student = await Student.findById(booking.studentId);
  await notify({
    userId: student.userId,
    type: "BOOKING_REJECTED",
    title: "Tutor declined your request",
    message: "Your booking request was declined.",
    relatedEntityType: "BOOKING",
    relatedEntityId: booking._id,
  });
  res.json({ booking });
});

router.post("/:id/cancel", requireAuth, async (req, res) => {
  const { student, tutor } = await getParticipantProfiles(req.user.id);
  const bookingId = idParam(req.params.id);
  const dbSession = await mongoose.startSession();
  let booking;
  let paidPayment;
  try {
    await dbSession.withTransaction(async () => {
      booking = await Booking.findOne({
        _id: bookingId,
        ...participantFilter(student, tutor),
      }).session(dbSession);
      if (!booking) {
        throw new HttpError(404, "Booking not found.");
      }
      if (
        !["PENDING", "ACCEPTED", "CONFIRMED"].includes(booking.status) ||
        booking.scheduledStart <= new Date()
      ) {
        throw new HttpError(409, "This booking can no longer be cancelled.");
      }
      booking.status = "CANCELLED";
      booking.cancelledAt = new Date();
      booking.cancelledBy = req.user.id;
      booking.cancellationReason =
        typeof req.body?.reason === "string"
          ? req.body.reason.slice(0, 1000)
          : undefined;

      paidPayment = await Payment.findOne({
        bookingId: booking._id,
        status: "SUCCESS",
      }).sort({ createdAt: -1 }).session(dbSession);
      if (paidPayment) {
        booking.paymentStatus = "REFUND_PENDING";
        paidPayment.status = "REFUND_PENDING";
        await paidPayment.save({ session: dbSession });
      }
      await booking.save({ session: dbSession });
      await Session.updateOne(
        { bookingId: booking._id, status: "SCHEDULED" },
        { $set: { status: "CANCELLED" } },
        { session: dbSession }
      );
    });
  } finally {
    await dbSession.endSession();
  }
  const [studentProfile, tutorProfile] = await Promise.all([
    Student.findById(booking.studentId),
    Tutor.findById(booking.tutorId),
  ]);
  if (!studentProfile || !tutorProfile) {
    throw new HttpError(409, "Booking participant profiles are missing.");
  }
  const recipientId = studentProfile.userId.equals(req.user.id)
    ? tutorProfile.userId
    : studentProfile.userId;
  await notify({
    userId: recipientId,
    type: "BOOKING_CANCELLED",
    title: "Booking cancelled",
    message: paidPayment
      ? "The booking was cancelled; its payment refund is pending review."
      : "The booking was cancelled.",
    relatedEntityType: "BOOKING",
    relatedEntityId: booking._id,
  });
  res.json({
    booking,
    refundStatus: paidPayment ? "REFUND_PENDING" : null,
  });
});

module.exports = router;
