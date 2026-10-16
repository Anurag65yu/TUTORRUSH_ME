const express = require("express");
const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const Session = require("../models/Session");
const Student = require("../models/Student");
const Tutor = require("../models/Tutor");
const { requireAuth, requireVerifiedEmail } = require("../middleware/auth");
const { notify } = require("../utils/notifications");
const {
  HttpError,
  idParam,
  pageOptions,
  parseISODateTime,
} = require("../utils/http");

const router = express.Router();

async function participantFilter(userId) {
  const [student, tutor] = await Promise.all([
    Student.findOne({ userId }),
    Tutor.findOne({ userId }),
  ]);
  const participants = [
    ...(student ? [{ studentId: student._id }] : []),
    ...(tutor ? [{ tutorId: tutor._id }] : []),
  ];
  return participants.length ? { $or: participants } : { _id: null };
}

function isJoinAllowed(session, now = new Date()) {
  const from = session.joinAllowedFrom ||
    new Date(session.scheduledStart.getTime() - 15 * 60_000);
  const until = session.joinAllowedUntil || session.scheduledEnd;
  return now >= from && now <= until;
}

router.get("/", requireAuth, async (req, res) => {
  const participantFilterQuery = await participantFilter(req.user.id);
  const { page, limit, skip } = pageOptions(req.query);
  const filter = participantFilterQuery;
  if (req.query.status) {
    if (!["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"].includes(req.query.status)) {
      throw new HttpError(400, "Invalid session status.");
    }
    filter.status = req.query.status;
  }
  const [sessions, total] = await Promise.all([
    Session.find(filter)
      .select("-meetingReference")
      .sort({ scheduledStart: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Session.countDocuments(filter),
  ]);
  res.json({ sessions, page, limit, total });
});

router.get("/:id", requireAuth, async (req, res) => {
  const session = await Session.findOne({
    _id: idParam(req.params.id),
    ...await participantFilter(req.user.id),
  }).select("+meetingReference");
  if (!session) {
    throw new HttpError(404, "Session not found.");
  }
  const result = session.toObject();
  if (!isJoinAllowed(session) || session.teachingMode !== "ONLINE") {
    delete result.meetingReference;
  }
  res.json({ session: result });
});

router.patch(
  "/:id/meeting",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const tutor = await Tutor.findOne({ userId: req.user.id });
    if (!tutor) {
      throw new HttpError(403, "Only the assigned tutor can manage meeting details.");
    }
    const session = await Session.findOne({
      _id: idParam(req.params.id),
      tutorId: tutor._id,
      status: "SCHEDULED",
      teachingMode: "ONLINE",
    }).select("+meetingReference");
    if (!session) {
      throw new HttpError(404, "Scheduled online session not found.");
    }
    const { meetingProvider, meetingReference, joinAllowedFrom, joinAllowedUntil } =
      req.body || {};
    if (
      typeof meetingProvider !== "string" ||
      meetingProvider.trim().length < 1 ||
      typeof meetingReference !== "string" ||
      meetingReference.trim().length < 1
    ) {
      throw new HttpError(400, "meetingProvider and meetingReference are required.");
    }
    session.meetingProvider = meetingProvider.trim().slice(0, 100);
    session.meetingReference = meetingReference.trim();
    if (joinAllowedFrom !== undefined) {
      session.joinAllowedFrom = parseISODateTime(joinAllowedFrom, "joinAllowedFrom");
    }
    if (joinAllowedUntil !== undefined) {
      session.joinAllowedUntil = parseISODateTime(joinAllowedUntil, "joinAllowedUntil");
    }
    if (session.joinAllowedFrom && session.joinAllowedUntil &&
        session.joinAllowedFrom >= session.joinAllowedUntil) {
      throw new HttpError(400, "Join window must have valid increasing dates.");
    }
    await session.save();
    const output = session.toObject();
    delete output.meetingReference;
    res.json({ session: output });
  }
);

router.post("/:id/start", requireAuth, requireVerifiedEmail, async (req, res) => {
  const participantQuery = await participantFilter(req.user.id);
  const sessionId = idParam(req.params.id);
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const session = await Session.findOne({
        _id: sessionId,
        ...participantQuery,
      }).session(dbSession);
      if (!session) {
        throw new HttpError(404, "Session not found.");
      }
      if (session.status !== "SCHEDULED" || !isJoinAllowed(session)) {
        throw new HttpError(409, "This session cannot be started now.");
      }
      const booking = await Booking.findOne({
        _id: session.bookingId,
        status: "CONFIRMED",
        paymentStatus: "PAID",
      }).session(dbSession);
      if (!booking) {
        throw new HttpError(409, "A confirmed, paid booking is required.");
      }

      const actualStart = new Date();
      const sessionUpdate = await Session.updateOne(
        { _id: session._id, status: "SCHEDULED" },
        { $set: { status: "IN_PROGRESS", actualStart } },
        { session: dbSession }
      );
      if (sessionUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Session was already started or changed.");
      }
      const bookingUpdate = await Booking.updateOne(
        { _id: booking._id, status: "CONFIRMED" },
        { $set: { status: "IN_PROGRESS" } },
        { session: dbSession }
      );
      if (bookingUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Booking changed before the session could start.");
      }
      const student = await Student.findById(session.studentId).session(dbSession);
      const tutor = await Tutor.findById(session.tutorId).session(dbSession);
      if (!student || !tutor) {
        throw new HttpError(409, "Booking participant profiles are missing.");
      }
      await notify({
        userId: student.userId,
        type: "SESSION_EVENT",
        title: "Session started",
        message: "Your tutoring session is now in progress.",
        relatedEntityType: "SESSION",
        relatedEntityId: session._id,
        session: dbSession,
      });
      await notify({
        userId: tutor.userId,
        type: "SESSION_EVENT",
        title: "Session started",
        message: "Your tutoring session is now in progress.",
        relatedEntityType: "SESSION",
        relatedEntityId: session._id,
        session: dbSession,
      });
    });
  } finally {
    await dbSession.endSession();
  }
  const session = await Session.findById(sessionId);
  res.json({ session });
});

router.post("/:id/complete", requireAuth, requireVerifiedEmail, async (req, res) => {
  const participantQuery = await participantFilter(req.user.id);
  const sessionId = idParam(req.params.id);
  const dbSession = await mongoose.startSession();
  try {
    await dbSession.withTransaction(async () => {
      const session = await Session.findOne({
        _id: sessionId,
        ...participantQuery,
        status: "IN_PROGRESS",
      }).session(dbSession);
      if (!session) {
        throw new HttpError(409, "Only an in-progress session can be completed.");
      }
      const actualEnd = new Date();
      const sessionUpdate = await Session.updateOne(
        { _id: session._id, status: "IN_PROGRESS" },
        { $set: { status: "COMPLETED", actualEnd } },
        { session: dbSession }
      );
      if (sessionUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Session was already completed or changed.");
      }
      const bookingUpdate = await Booking.updateOne(
        { _id: session.bookingId, status: "IN_PROGRESS" },
        { $set: { status: "COMPLETED", completedAt: actualEnd } },
        { session: dbSession }
      );
      if (bookingUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Booking changed before session completion.");
      }
      const student = await Student.findById(session.studentId).session(dbSession);
      const tutor = await Tutor.findById(session.tutorId).session(dbSession);
      if (!student || !tutor) {
        throw new HttpError(409, "Booking participant profiles are missing.");
      }
      await notify({
        userId: student.userId,
        type: "SESSION_EVENT",
        title: "Session completed",
        message: "Your tutoring session has been marked complete.",
        relatedEntityType: "SESSION",
        relatedEntityId: session._id,
        session: dbSession,
      });
      await notify({
        userId: tutor.userId,
        type: "SESSION_EVENT",
        title: "Session completed",
        message: "The tutoring session has been marked complete.",
        relatedEntityType: "SESSION",
        relatedEntityId: session._id,
        session: dbSession,
      });
    });
  } finally {
    await dbSession.endSession();
  }
  res.json({ session: await Session.findById(sessionId) });
});

module.exports = router;
