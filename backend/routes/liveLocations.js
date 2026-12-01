import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import { notify } from "../utils/notifications.js";
import { HttpError, idParam } from "../utils/http.js";
import Appointment from "../models/Appointment.js";
import AppointmentLiveLocation from "../models/AppointmentLiveLocation.js";
import express from "express";

const router = express.Router();
const travelStartOffsetMs = 3 * 60 * 60 * 1000;
const travelEndOffsetMs = 15 * 60 * 1000;
const minimumUpdateIntervalMs = 5 * 1000;
const retentionAfterAppointmentMs = 24 * 60 * 60 * 1000;

async function appointmentParticipant(appointmentId, userId, { allowEnded = false } = {}) {
  const appointment = await Appointment.findById(appointmentId)
    .populate("studentId", "userId")
    .populate("tutorId", "userId");
  if (!appointment) throw new HttpError(404, "Appointment not found.");
  if (!appointment.studentId?.userId || !appointment.tutorId?.userId) {
    throw new HttpError(409, "Appointment participant profiles are unavailable.");
  }
  if (appointment.teachingMode !== "OFFLINE") {
    throw new HttpError(409, "Live location is available for in-person appointments only.");
  }
  const participant = appointment.studentId.userId.equals(userId)
    ? "student"
    : appointment.tutorId.userId.equals(userId)
      ? "tutor"
      : null;
  if (!participant) {
    throw new HttpError(403, "Only the participants in this appointment can access live location.");
  }
  const ended = ["COMPLETED", "CANCELLED"].includes(appointment.status);
  if (
    !["ACCEPTED", "CONFIRMED", "IN_PROGRESS"].includes(appointment.status) &&
    !(allowEnded && ended)
  ) {
    throw new HttpError(409, "Live location requires a confirmed, in-person appointment.");
  }
  return { appointment, participant };
}

function withinTravelWindow(appointment, now = new Date()) {
  return now >= new Date(appointment.scheduledStart.getTime() - travelStartOffsetMs) &&
    now <= new Date(appointment.scheduledEnd.getTime() + travelEndOffsetMs);
}

function responseFor(location, participant, appointment) {
  const bothConsented = Boolean(
    location?.studentConsentedAt && location?.tutorConsentedAt
  );
  const travelInProgress = Boolean(
    location?.travelStartedAt &&
    !location?.travelEndedAt &&
    ["ACCEPTED", "CONFIRMED", "IN_PROGRESS"].includes(appointment.status) &&
    withinTravelWindow(appointment)
  );
  const shareTutorLocation = bothConsented && travelInProgress;
  return {
    ended: ["COMPLETED", "CANCELLED"].includes(appointment.status),
    studentConsented: Boolean(location?.studentConsentedAt),
    tutorConsented: Boolean(location?.tutorConsentedAt),
    sharing: shareTutorLocation,
    travelStarted: Boolean(location?.travelStartedAt),
    arrived: Boolean(location?.arrivedAt),
    arrivedAt: location?.arrivedAt || null,
    trackingWindowOpen: withinTravelWindow(appointment),
    ownRole: participant,
    tutorLocation: shareTutorLocation
      ? location?.tutorLocation || null
      : null,
  };
}

router.get("/:appointmentId", requireAuth, async (req, res) => {
  const { appointment, participant } = await appointmentParticipant(
    idParam(req.params.appointmentId),
    req.user.id,
    { allowEnded: true }
  );
  const location = await AppointmentLiveLocation.findOne({
    appointmentId: appointment._id,
  }).lean();
  res.json({ liveLocation: responseFor(location, participant, appointment) });
});

router.post(
  "/:appointmentId/consent",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const consent = req.body?.consent;
    if (typeof consent !== "boolean") {
      throw new HttpError(400, "consent must be a boolean.");
    }
    const { appointment, participant } = await appointmentParticipant(
      idParam(req.params.appointmentId),
      req.user.id
    );
    const field = participant === "student"
      ? "studentConsentedAt"
      : "tutorConsentedAt";
    if (!consent) {
      const existing = await AppointmentLiveLocation.findOne({
        appointmentId: appointment._id,
      });
      if (existing?.arrivedAt) {
        const updated = await AppointmentLiveLocation.findOneAndUpdate(
          { _id: existing._id },
          {
            $unset: {
              studentConsentedAt: "",
              tutorConsentedAt: "",
              tutorLocation: "",
            },
          },
          { new: true }
        ).lean();
        res.json({
          liveLocation: responseFor(updated, participant, appointment),
        });
        return;
      }
      await AppointmentLiveLocation.deleteOne({ appointmentId: appointment._id });
      res.json({
        liveLocation: responseFor(null, participant, appointment),
      });
      return;
    }
    const location = await AppointmentLiveLocation.findOneAndUpdate(
      { appointmentId: appointment._id },
      {
        $set: {
          [field]: new Date(),
          expiresAt: new Date(
            appointment.scheduledEnd.getTime() + retentionAfterAppointmentMs
          ),
        },
        $setOnInsert: {
          studentId: appointment.studentId.userId,
          tutorId: appointment.tutorId.userId,
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    res.json({ liveLocation: responseFor(location, participant, appointment) });
  }
);

router.post(
  "/:appointmentId/travel/start",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { appointment, participant } = await appointmentParticipant(
      idParam(req.params.appointmentId),
      req.user.id
    );
    if (participant !== "tutor") {
      throw new HttpError(403, "Only the assigned tutor can start travel.");
    }
    if (!withinTravelWindow(appointment)) {
      throw new HttpError(409, "Travel can only start within three hours of the session.");
    }
    const location = await AppointmentLiveLocation.findOneAndUpdate(
      {
        appointmentId: appointment._id,
        studentConsentedAt: { $exists: true },
        tutorConsentedAt: { $exists: true },
        travelStartedAt: { $exists: false },
        travelEndedAt: { $exists: false },
      },
      { $set: { travelStartedAt: new Date() } },
      { new: true }
    ).lean();
    if (!location) {
      throw new HttpError(
        409,
        "Both participants must consent before the tutor can start sharing live travel location."
      );
    }
    await Promise.all([
      notify({
        userId: appointment.studentId.userId,
        type: "SESSION_EVENT",
        title: "Tutor started travelling",
        message: "Your tutor has started travelling to the in-person session.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
      }),
      notify({
        userId: appointment.tutorId.userId,
        type: "SESSION_EVENT",
        title: "Travel started",
        message: "Your live location is now shared with this appointment's student.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
      }),
    ]);
    res.json({ liveLocation: responseFor(location, participant, appointment) });
  }
);

router.post(
  "/:appointmentId/travel/arrive",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { appointment, participant } = await appointmentParticipant(
      idParam(req.params.appointmentId),
      req.user.id
    );
    if (participant !== "tutor") {
      throw new HttpError(403, "Only the assigned tutor can mark arrival.");
    }
    const arrivedAt = new Date();
    const location = await AppointmentLiveLocation.findOneAndUpdate(
      {
        appointmentId: appointment._id,
        travelStartedAt: { $exists: true },
        travelEndedAt: { $exists: false },
      },
      {
        $set: { arrivedAt, travelEndedAt: arrivedAt },
        $unset: { tutorLocation: "" },
      },
      { new: true }
    ).lean();
    if (!location) {
      throw new HttpError(409, "Start travel before marking arrival.");
    }
    await Promise.all([
      notify({
        userId: appointment.studentId.userId,
        type: "SESSION_EVENT",
        title: "Tutor arrived",
        message: "Your tutor has marked themselves as arrived.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
      }),
      notify({
        userId: appointment.tutorId.userId,
        type: "SESSION_EVENT",
        title: "Arrival recorded",
        message: "Your arrival has been recorded for this appointment.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
      }),
    ]);
    res.json({ liveLocation: responseFor(location, participant, appointment) });
  }
);

router.post(
  "/:appointmentId/position",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const { latitude, longitude, accuracyMeters } = req.body || {};
    if (
      !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(accuracyMeters) || accuracyMeters < 0 ||
      accuracyMeters > 1000
    ) {
      throw new HttpError(
        400,
        "A valid latitude, longitude, and accuracy of 1,000 metres or better are required."
      );
    }
    const { appointment, participant } = await appointmentParticipant(
      idParam(req.params.appointmentId),
      req.user.id
    );
    if (participant !== "tutor") {
      throw new HttpError(403, "Only the assigned tutor can send travel location.");
    }
    if (!withinTravelWindow(appointment)) {
      throw new HttpError(409, "Live location updates are outside the travel window.");
    }
    const location = await AppointmentLiveLocation.findOne({
      appointmentId: appointment._id,
    });
    if (
      !location?.studentConsentedAt ||
      !location?.tutorConsentedAt ||
      !location?.travelStartedAt ||
      location?.travelEndedAt
    ) {
      throw new HttpError(
        403,
        "Both participants must consent and the tutor must start travel before location is shared."
      );
    }
    const position = {
      point: {
        type: "Point",
        coordinates: [longitude, latitude],
      },
      accuracyMeters,
      updatedAt: new Date(),
    };
    const updated = await AppointmentLiveLocation.findOneAndUpdate(
      {
        _id: location._id,
        studentConsentedAt: { $exists: true },
        tutorConsentedAt: { $exists: true },
        travelStartedAt: { $exists: true },
        travelEndedAt: { $exists: false },
        $or: [
          { "tutorLocation.updatedAt": { $exists: false } },
          {
            "tutorLocation.updatedAt": {
              $lte: new Date(Date.now() - minimumUpdateIntervalMs),
            },
          },
        ],
      },
      { $set: { tutorLocation: position } },
      { new: true, runValidators: true }
    );
    if (!updated) {
      const sharingStillActive = await AppointmentLiveLocation.exists({
        _id: location._id,
        studentConsentedAt: { $exists: true },
        tutorConsentedAt: { $exists: true },
        travelStartedAt: { $exists: true },
        travelEndedAt: { $exists: false },
      });
      if (!sharingStillActive) {
        throw new HttpError(403, "Location sharing has stopped for this appointment.");
      }
      throw new HttpError(429, "Wait before sending another location update.");
    }
    res.json({
      updatedAt: updated.tutorLocation.updatedAt,
      sharing: true,
    });
  }
);

export default router;
