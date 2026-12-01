import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import { notify } from "../utils/notifications.js";
import {
  HttpError,
  idParam,
  pageOptions,
  parseISODateTime,
} from "../utils/http.js";
import express from "express";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import Session from "../models/Session.js";
import Student from "../models/Student.js";
import Tutor from "../models/Tutor.js";
import AppointmentLiveLocation from "../models/AppointmentLiveLocation.js";
import {
  appointmentCompletionPolicy,
  calculateFinalAmountPaise,
} from "../services/appointmentLifecycle.js";

const router = express.Router();

async function participantFilter(userId) {
  const [student, tutor] = await Promise.all([
    Student.findOne({ userId }),
    Tutor.findOne({
      userId,
      verificationStatus: "APPROVED",
      profileStatus: "ACTIVE",
    }),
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

function canReadMeetingLink(session, now = new Date()) {
  return session.status === "IN_PROGRESS" || isJoinAllowed(session, now);
}

async function assignedTutor(userId) {
  const tutor = await Tutor.findOne({
    userId,
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
  });
  if (!tutor) {
    throw new HttpError(403, "Only the assigned tutor can manage this session.");
  }
  return tutor;
}

async function sessionParticipant(session, userId, dbSession) {
  let studentQuery = Student.findOne({ userId });
  let tutorQuery = Tutor.findOne({
    userId,
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
  });
  if (dbSession) {
    studentQuery = studentQuery.session(dbSession);
    tutorQuery = tutorQuery.session(dbSession);
  }
  const [student, tutor] = await Promise.all([studentQuery, tutorQuery]);

  if (student && student._id.equals(session.studentId)) {
    return { id: userId, role: "STUDENT" };
  }
  if (tutor && tutor._id.equals(session.tutorId)) {
    return { id: userId, role: "TUTOR" };
  }
  throw new HttpError(404, "Session not found.");
}

function validMeetingUrl(value) {
  try {
    const url = new URL(value);
    const secureOrLocal = url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    return secureOrLocal &&
      Boolean(url.hostname) &&
      !url.username &&
      !url.password;
  } catch {
    return false;
  }
}

async function completeSession(sessionId, userId, requireStudentRequest) {
  const dbSession = await mongoose.startSession();
  let alreadyCompleted = false;
  try {
    await dbSession.withTransaction(async () => {
      alreadyCompleted = false;
      const session = await Session.findById(sessionId).session(dbSession);
      if (!session) throw new HttpError(404, "Session not found.");
      const actor = await sessionParticipant(session, userId, dbSession);
      if (requireStudentRequest && actor.role !== "TUTOR") {
        throw new HttpError(403, "Only the assigned tutor can confirm an end request.");
      }
      if (session.status === "COMPLETED") {
        alreadyCompleted = true;
        return;
      }
      if (session.status !== "IN_PROGRESS" || !session.actualStart) {
        throw new HttpError(409, "Only an in-progress session can be completed.");
      }
      if (
        requireStudentRequest &&
        session.studentEndRequestStatus !== "PENDING"
      ) {
        throw new HttpError(409, "There is no pending student end request to confirm.");
      }

      const actualEnd = new Date();
      const billableDurationMs = actualEnd.getTime() - session.actualStart.getTime();
      const appointment = await Appointment.findOne({
        _id: session.appointmentId,
        status: "IN_PROGRESS",
      }).session(dbSession);
      if (!appointment) {
        throw new HttpError(409, "Appointment changed before session completion.");
      }
      let finalAmountPaise;
      try {
        finalAmountPaise = calculateFinalAmountPaise(
          appointment.hourlyRatePaise,
          billableDurationMs
        );
      } catch (error) {
        if (error instanceof RangeError) {
          throw new HttpError(409, error.message);
        }
        throw error;
      }
      const requestWasPending = session.studentEndRequestStatus === "PENDING";
      const sessionUpdate = await Session.updateOne(
        {
          _id: session._id,
          status: "IN_PROGRESS",
          ...(requireStudentRequest ? { studentEndRequestStatus: "PENDING" } : {}),
        },
        {
          $set: {
            status: "COMPLETED",
            actualEnd,
            billableDurationMs,
            finalAmountPaise,
            ...(requestWasPending
              ? {
                  studentEndRequestStatus: "CONFIRMED",
                  studentEndRespondedAt: actualEnd,
                }
              : {}),
            endedBy: actor.id,
            endedByRole: actor.role,
          },
          $push: {
            activity: {
              type: "SESSION_ENDED",
              actorId: actor.id,
              actorRole: actor.role,
              occurredAt: actualEnd,
            },
          },
        },
        { session: dbSession }
      );
      if (sessionUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Session was already completed or its end request changed.");
      }
      const nextAppointmentStatus = appointmentCompletionPolicy === "SESSION_END"
        ? "COMPLETED"
        : "SESSION_COMPLETED";
      const appointmentUpdate = await Appointment.updateOne(
        { _id: session.appointmentId, status: "IN_PROGRESS" },
        {
          $set: {
            status: nextAppointmentStatus,
            paymentStatus: "PENDING",
            ...(nextAppointmentStatus === "COMPLETED" ? { completedAt: actualEnd } : {}),
          },
        },
        { session: dbSession }
      );
      if (appointmentUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Appointment changed before session completion.");
      }
      const student = await Student.findById(session.studentId).session(dbSession);
      const tutorProfile = await Tutor.findById(session.tutorId).session(dbSession);
      if (!student || !tutorProfile) {
        throw new HttpError(409, "Appointment participant profiles are missing.");
      }
      await notify({
        userId: student.userId,
        type: "SESSION_EVENT",
        title: "Session completed",
        message: `Your session ended. The final amount is ₹${(finalAmountPaise / 100).toFixed(2)}; payment is now due.`,
        relatedEntityType: "SESSION",
        relatedEntityId: session._id,
        session: dbSession,
      });
      await notify({
        userId: tutorProfile.userId,
        type: "SESSION_EVENT",
        title: "Session completed",
        message: "The session ended. The student can now pay the final session amount.",
        relatedEntityType: "SESSION",
        relatedEntityId: session._id,
        session: dbSession,
      });
    });
  } finally {
    await dbSession.endSession();
  }
  const session = await Session.findById(sessionId);
  if (!alreadyCompleted && session?.appointmentId) {
    await AppointmentLiveLocation.deleteOne({ appointmentId: session.appointmentId });
  }
  return { session, alreadyCompleted };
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
  })
    .select("+meetingReference")
    .populate({ path: "startedBy", select: "name" })
    .populate({ path: "endedBy", select: "name" })
    .populate({ path: "activity.actorId", select: "name" });
  if (!session) {
    throw new HttpError(404, "Session not found.");
  }
  const result = session.toObject();
  const tutor = await Tutor.findOne({ userId: req.user.id }).select("_id");
  const isAssignedTutor = Boolean(
    tutor && tutor._id.equals(session.tutorId)
  );
  const canJoinMeeting = canReadMeetingLink(session);
  if (
    (!isAssignedTutor && !canJoinMeeting) ||
    session.teachingMode !== "ONLINE" ||
    !validMeetingUrl(result.meetingReference || "")
  ) {
    delete result.meetingReference;
  }
  res.json({ session: result });
});

router.patch(
  "/:id/meeting",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const tutor = await Tutor.findOne({
      userId: req.user.id,
      verificationStatus: "APPROVED",
      profileStatus: "ACTIVE",
    });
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
    const { meetingReference, joinAllowedFrom, joinAllowedUntil } =
      req.body || {};
    if (
      typeof meetingReference !== "string" ||
      meetingReference.trim().length > 2000 ||
      !validMeetingUrl(meetingReference.trim())
    ) {
      throw new HttpError(400, "meetingReference must be a valid HTTPS URL (HTTP is allowed only on localhost).");
    }
    session.meetingProvider = "Tutor-provided external meeting link";
    session.meetingReference = meetingReference.trim();
    if (joinAllowedFrom !== undefined) {
      session.joinAllowedFrom = parseISODateTime(joinAllowedFrom, "joinAllowedFrom");
    }
    if (joinAllowedUntil !== undefined) {
      session.joinAllowedUntil = parseISODateTime(joinAllowedUntil, "joinAllowedUntil");
    }
    const earliestJoin = new Date(session.scheduledStart.getTime() - 15 * 60_000);
    const latestJoin = session.scheduledEnd;
    if (
      (session.joinAllowedFrom && session.joinAllowedFrom < earliestJoin) ||
      (session.joinAllowedFrom && session.joinAllowedFrom > latestJoin) ||
      (session.joinAllowedUntil && session.joinAllowedUntil > latestJoin) ||
      (session.joinAllowedUntil && session.joinAllowedUntil < earliestJoin) ||
      (session.joinAllowedFrom && session.joinAllowedUntil &&
        session.joinAllowedFrom >= session.joinAllowedUntil)
    ) {
      throw new HttpError(400, "Join window must be valid and remain within 15 minutes before the scheduled start through the scheduled end.");
    }
    await session.save();
    const output = session.toObject();
    delete output.meetingReference;
    res.json({ session: output });
  }
);

router.post("/:id/start", requireAuth, requireVerifiedEmail, async (req, res) => {
  const sessionId = idParam(req.params.id);
  const dbSession = await mongoose.startSession();
  let alreadyStarted = false;
  try {
    await dbSession.withTransaction(async () => {
      alreadyStarted = false;
      const session = await Session.findById(sessionId)
        .select("+meetingReference")
        .session(dbSession);
      if (!session) {
        throw new HttpError(404, "Session not found.");
      }
      const actor = await sessionParticipant(session, req.user.id, dbSession);
      if (session.status === "IN_PROGRESS") {
        alreadyStarted = true;
        return;
      }
      if (session.status !== "SCHEDULED" || !isJoinAllowed(session)) {
        throw new HttpError(409, "This session cannot be started now.");
      }
      const appointment = await Appointment.findOne({
        _id: session.appointmentId,
        status: "ACCEPTED",
      }).session(dbSession);
      if (!appointment) {
        throw new HttpError(409, "An accepted appointment is required to start the session.");
      }
      if (
        session.teachingMode === "ONLINE" &&
        (!session.meetingReference || !validMeetingUrl(session.meetingReference))
      ) {
        throw new HttpError(409, "The tutor must add a valid online meeting link first.");
      }
      if (session.teachingMode === "OFFLINE") {
        const travel = await AppointmentLiveLocation.findOne({
          appointmentId: appointment._id,
          arrivedAt: { $exists: true },
          travelEndedAt: { $exists: true },
        }).session(dbSession);
        if (!travel) {
          throw new HttpError(409, "The tutor must mark arrival before starting this in-person session.");
        }
      }

      const actualStart = new Date();
      const sessionUpdate = await Session.updateOne(
        { _id: session._id, status: "SCHEDULED" },
        {
          $set: {
            status: "IN_PROGRESS",
            actualStart,
            startedBy: actor.id,
            startedByRole: actor.role,
          },
          $push: {
            activity: {
              type: "SESSION_STARTED",
              actorId: actor.id,
              actorRole: actor.role,
              occurredAt: actualStart,
            },
          },
        },
        { session: dbSession }
      );
      if (sessionUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Session was already started or changed.");
      }
      const appointmentUpdate = await Appointment.updateOne(
        { _id: appointment._id, status: "ACCEPTED" },
        { $set: { status: "IN_PROGRESS" } },
        { session: dbSession }
      );
      if (appointmentUpdate.modifiedCount !== 1) {
        throw new HttpError(409, "Appointment changed before the session could start.");
      }
      const student = await Student.findById(session.studentId).session(dbSession);
      const tutorProfile = await Tutor.findById(session.tutorId).session(dbSession);
      if (!student || !tutorProfile) {
        throw new HttpError(409, "Appointment participant profiles are missing.");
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
        userId: tutorProfile.userId,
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
  res.json({ session, alreadyStarted });
});

router.post("/:id/join", requireAuth, requireVerifiedEmail, async (req, res) => {
  const sessionId = idParam(req.params.id);
  const session = await Session.findById(sessionId).select("+meetingReference");
  if (!session) throw new HttpError(404, "Session not found.");
  const actor = await sessionParticipant(session, req.user.id);
  if (
    session.status !== "IN_PROGRESS" ||
    session.teachingMode !== "ONLINE" ||
    !validMeetingUrl(session.meetingReference || "")
  ) {
    throw new HttpError(409, "The online session is not available to join.");
  }
  const occurredAt = new Date();
  const update = await Session.updateOne(
    { _id: session._id, status: "IN_PROGRESS" },
    {
      $push: {
        activity: {
          type: "MEETING_LINK_OPENED",
          actorId: actor.id,
          actorRole: actor.role,
          occurredAt,
        },
      },
    }
  );
  if (update.modifiedCount !== 1) {
    throw new HttpError(409, "Session ended before the meeting link could be recorded.");
  }
  res.json({ recorded: true, occurredAt });
});

router.post(
  "/:id/request-end",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const student = await Student.findOne({ userId: req.user.id });
    if (!student) {
      throw new HttpError(403, "Only the student in this session can request an end.");
    }
    const sessionId = idParam(req.params.id);
    const dbSession = await mongoose.startSession();
    let alreadyRequested = false;
    try {
      await dbSession.withTransaction(async () => {
        const session = await Session.findOne({
          _id: sessionId,
          studentId: student._id,
        }).session(dbSession);
        if (!session) throw new HttpError(404, "Session not found.");
        if (session.status !== "IN_PROGRESS") {
          throw new HttpError(409, "Only an in-progress session can receive an end request.");
        }
        if (session.studentEndRequestStatus === "PENDING") {
          alreadyRequested = true;
          return;
        }
        const requestedAt = new Date();
        const update = await Session.updateOne(
          {
            _id: session._id,
            status: "IN_PROGRESS",
            studentEndRequestStatus: { $ne: "PENDING" },
          },
          {
            $set: {
              studentEndRequestStatus: "PENDING",
              studentEndRequestedAt: requestedAt,
            },
            $push: {
              activity: {
                type: "SESSION_END_REQUESTED",
                actorId: req.user.id,
                actorRole: "STUDENT",
                occurredAt: requestedAt,
              },
            },
          },
          { session: dbSession }
        );
        if (update.modifiedCount !== 1) {
          throw new HttpError(409, "Session changed before the end request could be sent.");
        }
        const tutor = await Tutor.findById(session.tutorId).session(dbSession);
        if (!tutor) throw new HttpError(409, "Tutor profile is unavailable.");
        await notify({
          userId: tutor.userId,
          type: "SESSION_EVENT",
          title: "Student requested to end the session",
          message: "Review the student's request and confirm or decline it. Billing continues until the session is ended.",
          relatedEntityType: "SESSION",
          relatedEntityId: session._id,
          session: dbSession,
        });
      });
    } finally {
      await dbSession.endSession();
    }
    res.json({
      session: await Session.findById(sessionId),
      alreadyRequested,
    });
  }
);

router.patch(
  "/:id/request-end",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const tutor = await assignedTutor(req.user.id);
    const sessionId = idParam(req.params.id);
    const decision = req.body?.decision;
    if (!["CONFIRM", "DECLINE"].includes(decision)) {
      throw new HttpError(400, "decision must be CONFIRM or DECLINE.");
    }
    if (decision === "CONFIRM") {
      const result = await completeSession(sessionId, tutor.userId, true);
      res.json({
        ...result,
        completionPolicy: appointmentCompletionPolicy,
      });
      return;
    }

    const dbSession = await mongoose.startSession();
    try {
      await dbSession.withTransaction(async () => {
        const session = await Session.findOne({
          _id: sessionId,
          tutorId: tutor._id,
          status: "IN_PROGRESS",
          studentEndRequestStatus: "PENDING",
        }).session(dbSession);
        if (!session) {
          throw new HttpError(409, "There is no pending student end request to decline.");
        }
        const respondedAt = new Date();
        const update = await Session.updateOne(
          {
            _id: session._id,
            status: "IN_PROGRESS",
            studentEndRequestStatus: "PENDING",
          },
          {
            $set: {
              studentEndRequestStatus: "DECLINED",
              studentEndRespondedAt: respondedAt,
            },
            $push: {
              activity: {
                type: "SESSION_END_REQUEST_DECLINED",
                actorId: req.user.id,
                actorRole: "TUTOR",
                occurredAt: respondedAt,
              },
            },
          },
          { session: dbSession }
        );
        if (update.modifiedCount !== 1) {
          throw new HttpError(409, "The student end request changed before it could be declined.");
        }
        const student = await Student.findById(session.studentId).session(dbSession);
        if (!student) throw new HttpError(409, "Student profile is unavailable.");
        await notify({
          userId: student.userId,
          type: "SESSION_EVENT",
          title: "Session end request declined",
          message: "The tutor declined your request. The session remains in progress and billing continues.",
          relatedEntityType: "SESSION",
          relatedEntityId: session._id,
          session: dbSession,
        });
      });
    } finally {
      await dbSession.endSession();
    }
    res.json({ session: await Session.findById(sessionId) });
  }
);

router.post("/:id/complete", requireAuth, requireVerifiedEmail, async (req, res) => {
  const sessionId = idParam(req.params.id);
  const result = await completeSession(sessionId, req.user.id, false);
  res.json({
    ...result,
    completionPolicy: appointmentCompletionPolicy,
  });
});

export default router;
export { canReadMeetingLink };
