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
import Student from "../models/Student.js";
import Tutor from "../models/Tutor.js";
import Appointment from "../models/Appointment.js";
import LearningRequirement from "../models/LearningRequirement.js";
import Payment from "../models/Payment.js";
import Session from "../models/Session.js";
import AppointmentLiveLocation from "../models/AppointmentLiveLocation.js";
import {
  createSessionForAppointment,
  hasActiveStudentAppointment,
  hasActiveTutorCommitment,
} from "../services/appointmentLifecycle.js";
import {
  distanceMeters,
  validateFreshLocation,
  validateLocationAccuracy,
  validateOfflineAcceptanceLocation,
} from "../utils/location.js";

const router = express.Router();
const ACTIVE_APPOINTMENT_STATES = [
  "PENDING",
  "ACCEPTED",
  "CONFIRMED",
  "IN_PROGRESS",
  "SESSION_COMPLETED",
];

async function getParticipantProfiles(userId) {
  const [student, tutor] = await Promise.all([
    Student.findOne({ userId }),
    Tutor.findOne({
      userId,
      verificationStatus: "APPROVED",
      profileStatus: "ACTIVE",
    }),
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
    throw new HttpError(409, "Create a student profile before appointment a tutor.");
  }

  const {
    tutorId,
    requirementId,
    scheduledStart,
    teachingMode,
    location,
    locationCapturedAt,
  } = req.body || {};
  const tutor = await Tutor.findOne({
    _id: idParam(tutorId),
    applicationStatus: "APPROVED",
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    acceptingRequests: true,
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
  let appointmentLocation = location;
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
    throw new HttpError(400, "A city is required for offline appointments.");
  }
  if (teachingMode === "OFFLINE") {
    validateLocationAccuracy(req.body?.locationAccuracyMeters);
    const coordinatesCapturedAt = validateFreshLocation(
      location,
      locationCapturedAt
    );
    appointmentLocation = { ...location, coordinatesCapturedAt };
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
    throw new HttpError(400, "Offline appointment city must match the requirement.");
  }
  if (
    teachingMode === "OFFLINE" &&
    requirement.location?.city &&
    tutor.location?.city &&
    requirement.location.city.toLowerCase() !== tutor.location.city.toLowerCase()
  ) {
    throw new HttpError(400, "Tutor does not serve the requested city.");
  }
  const hourlyRatePaise = tutor.pricing.hourlyRatePaise;
  const amountPaise = Math.max(
    1,
    Math.round((hourlyRatePaise * durationMinutes) / 60)
  );
  if (!Number.isSafeInteger(amountPaise)) {
    throw new HttpError(400, "Calculated appointment amount exceeds the supported range.");
  }
  if (amountPaise > requirement.budget.maxAmountPaise) {
    throw new HttpError(400, "Tutor's calculated price exceeds the requirement budget.");
  }

  const dbSession = await mongoose.startSession();
  let appointment;
  let agreedRatePaise = hourlyRatePaise;
  let agreedAmountPaise = amountPaise;
  try {
    await dbSession.withTransaction(async () => {
      const studentLock = await Student.updateOne(
        { _id: student._id },
        { $inc: { appointmentLockVersion: 1 } },
        { session: dbSession }
      );
      const tutorLock = await Tutor.updateOne(
        {
          _id: tutor._id,
          applicationStatus: "APPROVED",
          verificationStatus: "APPROVED",
          profileStatus: "ACTIVE",
          acceptingRequests: true,
        },
        { $inc: { appointmentLockVersion: 1 } },
        { session: dbSession }
      );
      if (studentLock.matchedCount !== 1 || tutorLock.matchedCount !== 1) {
        throw new HttpError(409, "The student or tutor profile is no longer eligible.");
      }
      if (await hasActiveStudentAppointment(student._id, dbSession)) {
        throw new HttpError(409, "You already have an active appointment. Complete or cancel it before requesting another tutor.");
      }
      if (await hasActiveTutorCommitment(tutor._id, dbSession)) {
        throw new HttpError(409, "This tutor is currently committed to an active appointment.");
      }
      const currentTutor = await Tutor.findById(tutor._id).session(dbSession);
      if (
        !currentTutor ||
        !currentTutor.teachingModes.includes(teachingMode) ||
        !tutorTeachesRequirement(currentTutor, requirement)
      ) {
        throw new HttpError(409, "Tutor eligibility changed before appointment.");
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
      const conflict = await Appointment.exists({
        status: { $in: ACTIVE_APPOINTMENT_STATES },
        scheduledStart: { $lt: end },
        scheduledEnd: { $gt: start },
        $or: [
          { tutorId: tutor._id },
          { studentId: student._id },
        ],
      }).session(dbSession);
      if (conflict) {
        throw new HttpError(409, "This time overlaps another active appointment.");
      }
      if (
        teachingMode === "OFFLINE" &&
        requirement.location?.coordinates?.coordinates &&
        distanceMeters(
          appointmentLocation.coordinates.coordinates,
          requirement.location.coordinates.coordinates
        ) > 50_000
      ) {
        throw new HttpError(400, "Offline appointment location must be within 50 km of the learning request.");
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
            appointmentLocation.city.trim().toLowerCase()) ||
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
        throw new HttpError(409, "Requirement changed before appointment.");
      }

      const created = await Appointment.create([{
        studentId: student._id,
        tutorId: tutor._id,
        requirementId: requirement._id,
        scheduledStart: start,
        scheduledEnd: end,
        durationMinutes,
        teachingMode,
        location: teachingMode === "OFFLINE" ? appointmentLocation : undefined,
        hourlyRatePaise: agreedRatePaise,
        amountPaise: agreedAmountPaise,
        currency: "INR",
      }], { session: dbSession });
      appointment = created[0];
      await notify({
        userId: tutor.userId,
        type: "APPOINTMENT_REQUEST",
        title: "New tutoring request",
        message: "A student has requested a tutoring session.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
        session: dbSession,
      });
    });
  } finally {
    await dbSession.endSession();
  }
  res.status(201).json({ appointment });
});

router.get("/", requireAuth, async (req, res) => {
  const { student, tutor } = await getParticipantProfiles(req.user.id);
  const { page, limit, skip } = pageOptions(req.query);
  const filter = participantFilter(student, tutor);
  if (req.query.status) {
    if (![
      "PENDING", "ACCEPTED", "CONFIRMED", "IN_PROGRESS",
      "SESSION_COMPLETED", "COMPLETED", "REJECTED", "CANCELLED",
    ].includes(req.query.status)) {
      throw new HttpError(400, "Invalid appointment status.");
    }
    filter.status = req.query.status;
  }
  const [appointments, total] = await Promise.all([
    Appointment.find(filter)
      .populate({
        path: "sessionId",
        select: "status actualStart actualEnd billableDurationMs finalAmountPaise meetingProvider joinAllowedFrom joinAllowedUntil",
      })
      .sort({ scheduledStart: -1 })
      .skip(skip)
      .limit(limit)
      .populate({
        path: "studentId",
        select: "userId location.city",
        populate: { path: "userId", select: "name" },
      })
      .populate({
        path: "tutorId",
        select: "userId",
        populate: { path: "userId", select: "name" },
      })
      .populate({
        path: "requirementId",
        select: "subjectId customTopic description difficulty",
        populate: { path: "subjectId", select: "name" },
      })
      .lean(),
    Appointment.countDocuments(filter),
  ]);
  res.json({ appointments, page, limit, total });
});

router.get("/:id", requireAuth, async (req, res) => {
  const { student, tutor } = await getParticipantProfiles(req.user.id);
  const filter = { _id: idParam(req.params.id), ...participantFilter(student, tutor) };
  const appointment = await Appointment.findOne(filter)
    .populate("requirementId")
    .lean();
  if (!appointment) {
    throw new HttpError(404, "Appointment not found.");
  }
  const session = await Session.findOne({ appointmentId: appointment._id })
    .select("-meetingReference")
    .lean();
  res.json({ appointment, session });
});

router.post("/:id/accept", requireAuth, requireVerifiedEmail, async (req, res) => {
  const { tutor } = await getParticipantProfiles(req.user.id);
  if (!tutor) {
    throw new HttpError(403, "Only the assigned tutor can accept a appointment.");
  }
  const appointmentId = idParam(req.params.id);
  const dbSession = await mongoose.startSession();
  let appointment;
  let alreadyAccepted = false;
  try {
    await dbSession.withTransaction(async () => {
      alreadyAccepted = false;
      appointment = await Appointment.findOne({
        _id: appointmentId,
        tutorId: tutor._id,
      }).session(dbSession);
      if (!appointment) throw new HttpError(404, "Appointment not found.");
      if (appointment.status === "ACCEPTED") {
        let session = await Session.findOne({
          appointmentId: appointment._id,
        }).session(dbSession);
        if (!session) {
          session = await createSessionForAppointment(appointment, dbSession);
        }
        if (!appointment.sessionId?.equals(session._id)) {
          appointment.sessionId = session._id;
          await appointment.save({ session: dbSession });
        }
        alreadyAccepted = true;
        return;
      }
      if (appointment.status !== "PENDING") {
        throw new HttpError(409, "Only pending appointments can be accepted.");
      }
      if (appointment.scheduledStart <= new Date()) {
        throw new HttpError(409, "This appointment's scheduled start time has passed.");
      }
      const studentLock = await Student.updateOne(
        { _id: appointment.studentId },
        { $inc: { appointmentLockVersion: 1 } },
        { session: dbSession }
      );
      const tutorLock = await Tutor.updateOne(
        {
          _id: tutor._id,
          applicationStatus: "APPROVED",
          verificationStatus: "APPROVED",
          profileStatus: "ACTIVE",
          acceptingRequests: true,
        },
        { $inc: { appointmentLockVersion: 1 } },
        { session: dbSession }
      );
      if (studentLock.matchedCount !== 1) {
        throw new HttpError(409, "Student profile is unavailable.");
      }
      if (tutorLock.matchedCount !== 1) {
        throw new HttpError(409, "Tutor availability changed before this appointment could be accepted.");
      }
      if (await hasActiveTutorCommitment(tutor._id, dbSession)) {
        throw new HttpError(409, "You are already committed to an active appointment.");
      }
      if (await hasActiveStudentAppointment(
        appointment.studentId,
        dbSession,
        appointment._id
      )) {
        throw new HttpError(409, "This student already has another active appointment.");
      }
      if (appointment.teachingMode === "OFFLINE") {
        const tutorFix = req.body?.locationFix;
        const studentCoordinates = appointment.location?.coordinates?.coordinates;
        validateOfflineAcceptanceLocation(tutorFix, studentCoordinates);
      }
      appointment.status = "ACCEPTED";
      const session = await createSessionForAppointment(appointment, dbSession);
      appointment.sessionId = session._id;
      await appointment.save({ session: dbSession });
      const student = await Student.findById(appointment.studentId).session(dbSession);
      if (!student) throw new HttpError(409, "Student profile is unavailable.");
      await notify({
        userId: student.userId,
        type: "APPOINTMENT_ACCEPTED",
        title: "Tutor accepted your request",
        message: "Your appointment is scheduled. The tutor will add session details before it starts; payment is due after the session.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
        session: dbSession,
      });
      await notify({
        userId: tutor.userId,
        type: "APPOINTMENT_CONFIRMED",
        title: "Appointment accepted",
        message: "Your appointment is accepted. Add an online meeting link if needed, then start the session at the scheduled time.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
        session: dbSession,
      });
    });
  } finally {
    await dbSession.endSession();
  }
  appointment = await Appointment.findById(appointmentId).populate("sessionId");
  res.json({ appointment, alreadyAccepted });
});

router.post("/:id/reject", requireAuth, async (req, res) => {
  const { tutor } = await getParticipantProfiles(req.user.id);
  if (!tutor) {
    throw new HttpError(403, "Only the assigned tutor can reject a appointment.");
  }
  const appointment = await Appointment.findOne({
    _id: idParam(req.params.id),
    tutorId: tutor._id,
    status: "PENDING",
  });
  if (!appointment) {
    throw new HttpError(404, "Pending appointment not found.");
  }
  appointment.status = "REJECTED";
  await appointment.save();
  const student = await Student.findById(appointment.studentId);
  await notify({
    userId: student.userId,
    type: "APPOINTMENT_REJECTED",
    title: "Tutor declined your request",
    message: "Your appointment request was declined.",
    relatedEntityType: "APPOINTMENT",
    relatedEntityId: appointment._id,
  });
  res.json({ appointment });
});

router.post("/:id/cancel", requireAuth, async (req, res) => {
  const { student, tutor } = await getParticipantProfiles(req.user.id);
  const appointmentId = idParam(req.params.id);
  const dbSession = await mongoose.startSession();
  let appointment;
  let paidPayment;
  try {
    await dbSession.withTransaction(async () => {
      appointment = await Appointment.findOne({
        _id: appointmentId,
        ...participantFilter(student, tutor),
      }).session(dbSession);
      if (!appointment) {
        throw new HttpError(404, "Appointment not found.");
      }
      if (
        !["PENDING", "ACCEPTED", "CONFIRMED"].includes(appointment.status)
      ) {
        throw new HttpError(409, "This appointment can no longer be cancelled.");
      }
      const session = await Session.findOne({
        appointmentId: appointment._id,
      }).session(dbSession);
      if (session && (session.status !== "SCHEDULED" || session.actualStart)) {
        throw new HttpError(409, "A session cannot be cancelled after it has started.");
      }
      appointment.status = "CANCELLED";
      appointment.cancelledAt = new Date();
      appointment.cancelledBy = req.user.id;
      appointment.cancellationReason =
        typeof req.body?.reason === "string"
          ? req.body.reason.slice(0, 1000)
          : undefined;

      paidPayment = await Payment.findOne({
        appointmentId: appointment._id,
        status: "SUCCESS",
      }).sort({ createdAt: -1 }).session(dbSession);
      if (paidPayment) {
        appointment.paymentStatus = "REFUND_PENDING";
        paidPayment.status = "REFUND_PENDING";
        await paidPayment.save({ session: dbSession });
      }
      await appointment.save({ session: dbSession });
      await Session.updateOne(
        { appointmentId: appointment._id, status: "SCHEDULED" },
        { $set: { status: "CANCELLED" } },
        { session: dbSession }
      );
    });
  } finally {
    await dbSession.endSession();
  }
  await AppointmentLiveLocation.deleteOne({ appointmentId: appointment._id });
  const [studentProfile, tutorProfile] = await Promise.all([
    Student.findById(appointment.studentId),
    Tutor.findById(appointment.tutorId),
  ]);
  if (!studentProfile || !tutorProfile) {
    throw new HttpError(409, "Appointment participant profiles are missing.");
  }
  const recipientId = studentProfile.userId.equals(req.user.id)
    ? tutorProfile.userId
    : studentProfile.userId;
  await notify({
    userId: recipientId,
    type: "APPOINTMENT_CANCELLED",
    title: "Appointment cancelled",
    message: paidPayment
      ? "The appointment was cancelled; its payment refund is pending review."
      : "The appointment was cancelled.",
    relatedEntityType: "APPOINTMENT",
    relatedEntityId: appointment._id,
  });
  res.json({
    appointment,
    refundStatus: paidPayment ? "REFUND_PENDING" : null,
  });
});

export default router;
