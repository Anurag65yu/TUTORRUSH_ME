import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import {
  HttpError,
  idParam,
  pageOptions,
  parseISODateTime,
} from "../utils/http.js";
import express from "express";
import mongoose from "mongoose";
import { notify } from "../utils/notifications.js";
import Appointment from "../models/Appointment.js";
import LearningRequirement from "../models/LearningRequirement.js";
import Student from "../models/Student.js";
import Subject from "../models/Subject.js";
import Topic from "../models/Topic.js";
import Tutor from "../models/Tutor.js";
import User from "../models/User.js";
import {
  approximatePoint,
  distanceMeters,
  validateCoordinates,
  validateFreshLocation,
  validateLocationAccuracy,
  validateOfflineAcceptanceLocation,
} from "../utils/location.js";
import {
  activeTutorCommitmentFilter,
  createSessionForAppointment,
  hasActiveTutorCommitment,
} from "../services/appointmentLifecycle.js";

const router = express.Router();
const ACTIVE_APPOINTMENT_STATES = [
  "PENDING",
  "ACCEPTED",
  "CONFIRMED",
  "IN_PROGRESS",
  "SESSION_COMPLETED",
];
const editableFields = [
  "subjectId",
  "topicId",
  "customTopic",
  "difficulty",
  "description",
  "durationMinutes",
  "budget",
  "preferredTimeSlots",
  "teachingMode",
  "location",
];

function pick(source, fields) {
  return Object.fromEntries(
    fields.filter(field => Object.hasOwn(source || {}, field))
      .map(field => [field, source[field]])
  );
}

async function validateCatalogue(subjectId, topicId) {
  if (!mongoose.isValidObjectId(subjectId)) {
    throw new HttpError(400, "A valid subjectId is required.");
  }
  const subject = await Subject.findOne({ _id: subjectId, isActive: true });
  if (!subject) {
    throw new HttpError(400, "Subject is invalid or inactive.");
  }
  if (topicId) {
    if (!mongoose.isValidObjectId(topicId)) {
      throw new HttpError(400, "A valid topicId is required.");
    }
    const topic = await Topic.findOne({
      _id: topicId,
      subjectId,
      isActive: true,
    });
    if (!topic) {
      throw new HttpError(400, "Topic must be active and belong to the subject.");
    }
  }
}

async function studentProfile(userId) {
  const student = await Student.findOne({ userId });
  if (!student) {
    throw new HttpError(409, "Create a student profile before managing requirements.");
  }
  return student;
}

router.post("/", requireAuth, requireVerifiedEmail, async (req, res) => {
  const student = await studentProfile(req.user.id);
  const body = req.body || {};
  const teachingMode = body.teachingMode ?? "EITHER";
  if (!["ONLINE", "OFFLINE", "EITHER"].includes(teachingMode)) {
    throw new HttpError(400, "teachingMode must be ONLINE, OFFLINE, or EITHER.");
  }
  const hasTopic = body.topicId != null;
  const hasCustomTopic =
    typeof body.customTopic === "string" && body.customTopic.trim().length > 0;
  if (hasTopic === hasCustomTopic) {
    throw new HttpError(400, "Provide exactly one of topicId or customTopic.");
  }
  let requirementLocation = body.location;
  if (teachingMode !== "ONLINE") {
    if (!body.location?.city?.trim()) {
      throw new HttpError(400, "A city is required for an in-person teaching request.");
    }
    validateLocationAccuracy(body.locationAccuracyMeters);
    const coordinatesCapturedAt = validateFreshLocation(
      body.location,
      body.locationCapturedAt
    );
    requirementLocation = { ...body.location, coordinatesCapturedAt };
  } else if (body.location) {
    validateCoordinates(body.location);
  }
  await validateCatalogue(body.subjectId, body.topicId);
  validatePreferredSlots(body.preferredTimeSlots);
  if (
    !Array.isArray(body.preferredTimeSlots) ||
    body.preferredTimeSlots.length !== 1 ||
    new Date(body.preferredTimeSlots[0].endAt) -
      new Date(body.preferredTimeSlots[0].startAt) <
      Number(body.durationMinutes) * 60_000
  ) {
    throw new HttpError(400, "Choose one future session date and time that fits the requested duration.");
  }
  const requirement = await LearningRequirement.create({
    ...pick({ ...body, teachingMode, location: requirementLocation }, editableFields),
    studentId: student._id,
  });
  const [topic, studentUser] = await Promise.all([
    requirement.topicId ? Topic.findById(requirement.topicId).select("name").lean() : null,
    User.findById(student.userId).select("name").lean(),
  ]);
  const tutors = await Tutor.find({
    applicationStatus: "APPROVED",
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    acceptingRequests: true,
    "expertise.subjectId": requirement.subjectId,
  })
    .populate("expertise.topicIds", "name")
    .select("userId expertise teachingModes location pricing")
    .lean();
  const matchedTutors = tutors.filter(tutor =>
    tutorMatchesRequirement(tutor, requirement, topic?.name)
  );
  await Promise.all(matchedTutors.map(tutor => notify({
    userId: tutor.userId,
    type: "APPOINTMENT_REQUEST",
    title: "New matching teaching request",
    message: `${studentUser?.name || "A student"} needs help with ${topic?.name || requirement.customTopic}. Open your tutor dashboard to review the order.`,
    relatedEntityType: "REQUIREMENT",
    relatedEntityId: requirement._id,
  })));
  res.status(201).json({ requirement });
});

router.get("/", requireAuth, async (req, res) => {
  const student = await Student.findOne({ userId: req.user.id });
  const { page, limit, skip } = pageOptions(req.query);
  const filter = student
    ? { studentId: student._id }
    : { studentId: new mongoose.Types.ObjectId() };
  if (req.query.status) {
    if (!["ACTIVE", "MATCHED", "CLOSED", "CANCELLED"].includes(req.query.status)) {
      throw new HttpError(400, "Invalid requirement status.");
    }
    filter.status = req.query.status;
  }
  const [requirements, total] = await Promise.all([
    LearningRequirement.find(filter)
      .populate("subjectId", "name")
      .populate("topicId", "name")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LearningRequirement.countDocuments(filter),
  ]);
  res.json({ requirements, page, limit, total });
});

router.get("/:id", requireAuth, async (req, res, next) => {
  if (req.params.id === "open") return next();
  const student = await studentProfile(req.user.id);
  const requirement = await LearningRequirement.findOne({
    _id: idParam(req.params.id),
    studentId: student._id,
  });
  if (!requirement) {
    throw new HttpError(404, "Learning requirement not found.");
  }
  res.json({ requirement });
});

router.patch("/:id", requireAuth, requireVerifiedEmail, async (req, res) => {
  const student = await studentProfile(req.user.id);
  const requirement = await LearningRequirement.findOne({
    _id: idParam(req.params.id),
    studentId: student._id,
  });
  if (!requirement) {
    throw new HttpError(404, "Learning requirement not found.");
  }
  if (requirement.status !== "ACTIVE") {
    throw new HttpError(409, "Only active requirements can be edited.");
  }
  const update = pick(req.body, editableFields);
  if (!Object.keys(update).length) {
    throw new HttpError(400, "No editable requirement fields supplied.");
  }
  if (update.location) validateCoordinates(update.location);
  const nextSubjectId = update.subjectId || requirement.subjectId;
  const nextTopicId = Object.hasOwn(update, "topicId")
    ? update.topicId
    : requirement.topicId;
  const nextCustomTopic = Object.hasOwn(update, "customTopic")
    ? update.customTopic
    : requirement.customTopic;
  if ((nextTopicId != null) === Boolean(nextCustomTopic?.trim())) {
    throw new HttpError(400, "Provide exactly one of topicId or customTopic.");
  }
  if (Object.hasOwn(update, "subjectId") || Object.hasOwn(update, "topicId")) {
    await validateCatalogue(nextSubjectId, nextTopicId);
  }
  if (Object.hasOwn(update, "preferredTimeSlots")) {
    validatePreferredSlots(update.preferredTimeSlots);
  }

  Object.assign(requirement, update);
  await requirement.save();
  res.json({ requirement });
});

function validatePreferredSlots(slots) {
  if (slots === undefined) return;
  if (!Array.isArray(slots)) {
    throw new HttpError(400, "preferredTimeSlots must be an array.");
  }
  for (const [index, slot] of slots.entries()) {
    const start = parseISODateTime(slot?.startAt, `preferredTimeSlots[${index}].startAt`);
    const end = parseISODateTime(slot?.endAt, `preferredTimeSlots[${index}].endAt`);
    if (end <= start) {
      throw new HttpError(400, "Each preferred time slot must end after it starts.");
    }
    if (start <= new Date()) {
      throw new HttpError(400, "Preferred time slots must be in the future.");
    }
  }
}

function tutorMatchesRequirement(tutor, requirement, topicName) {
  const subjectId = String(requirement.subjectId?._id || requirement.subjectId);
  const topicId = requirement.topicId
    ? String(requirement.topicId?._id || requirement.topicId)
    : null;
  const hasStudentCoordinates = Boolean(
    requirement.location?.coordinates?.coordinates?.length === 2
  );
  const hasTutorCoordinates = Boolean(
    tutor.location?.coordinates?.coordinates?.length === 2
  );
  const coordinatesMatch = hasStudentCoordinates && hasTutorCoordinates &&
    distanceMeters(
      requirement.location.coordinates.coordinates,
      tutor.location.coordinates.coordinates
    ) <= 50_000;
  const offlineLocationMatches =
    Boolean(requirement.location?.coordinatesCapturedAt) &&
    coordinatesMatch;
  const modeMatches = requirement.teachingMode === "EITHER"
    ? tutor.teachingModes.includes("ONLINE") ||
      (tutor.teachingModes.includes("OFFLINE") && offlineLocationMatches)
    : tutor.teachingModes.includes(requirement.teachingMode);
  const locationMatches = requirement.teachingMode !== "OFFLINE" ||
    offlineLocationMatches;
  const expertiseMatches = tutor.expertise.some(item => {
    if (String(item.subjectId?._id || item.subjectId) !== subjectId) return false;
    if (topicId) {
      return item.topicIds.some(tutorTopicId =>
        String(tutorTopicId?._id || tutorTopicId) === topicId
      ) ||
        (topicName && item.customTopics.some(topic =>
          topic.toLowerCase() === topicName.toLowerCase()
        ));
    }
    return item.customTopics.some(topic =>
      topic.toLowerCase() === requirement.customTopic.toLowerCase()
    );
  });
  const estimatedAmountPaise = Math.round(
    (tutor.pricing.hourlyRatePaise * requirement.durationMinutes) / 60
  );
  return modeMatches && locationMatches && expertiseMatches &&
    estimatedAmountPaise <= requirement.budget.maxAmountPaise;
}

router.get("/open", requireAuth, async (req, res) => {
  const tutor = await Tutor.findOne({
    userId: req.user.id,
    applicationStatus: "APPROVED",
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    acceptingRequests: true,
  }).lean();
  if (!tutor) {
    throw new HttpError(403, "Only approved tutors who are accepting requests can view open teaching requests.");
  }
  if (await hasActiveTutorCommitment(tutor._id)) {
    res.json({ requirements: [] });
    return;
  }
  const subjectIds = tutor.expertise.map(item => item.subjectId);
  const requirements = await LearningRequirement.find({
    status: "ACTIVE",
    subjectId: { $in: subjectIds },
  })
    .populate("subjectId", "name")
    .populate("topicId", "name")
    .sort({ createdAt: 1 })
    .limit(100)
    .lean();
  const openRequirements = requirements
    .filter(requirement => tutorMatchesRequirement(
      tutor,
      requirement,
      requirement.topicId?.name
    ))
    .map(requirement => ({
      ...requirement,
      location: {
        city: requirement.location?.city,
        state: requirement.location?.state,
        country: requirement.location?.country,
      },
      estimatedAmountPaise: Math.round(
        tutor.pricing.hourlyRatePaise * requirement.durationMinutes / 60
      ),
    }));
  res.json({ requirements: openRequirements });
});

router.post("/:id/accept", requireAuth, requireVerifiedEmail, async (req, res) => {
  const tutor = await Tutor.findOne({
    userId: req.user.id,
    applicationStatus: "APPROVED",
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    acceptingRequests: true,
  });
  if (!tutor) {
    throw new HttpError(403, "Only approved tutors who are accepting requests can accept a teaching order.");
  }
  const requirementId = idParam(req.params.id);
  const requirement = await LearningRequirement.findOne({
    _id: requirementId,
    status: "ACTIVE",
  }).populate("topicId", "name");
  if (!requirement) {
    const existingAppointment = await Appointment.findOne({
      requirementId,
      tutorId: tutor._id,
      status: { $in: ["ACCEPTED", "CONFIRMED", "IN_PROGRESS", "SESSION_COMPLETED", "COMPLETED"] },
    }).populate("sessionId");
    if (existingAppointment) {
      res.json({ appointment: existingAppointment, alreadyAccepted: true });
      return;
    }
    throw new HttpError(409, "This teaching request is no longer available.");
  }
  if (!tutorMatchesRequirement(tutor, requirement, requirement.topicId?.name)) {
    throw new HttpError(403, "This teaching request does not match your approved subjects, mode, or location.");
  }
  const slot = requirement.preferredTimeSlots[0];
  if (!slot || slot.endAt - slot.startAt < requirement.durationMinutes * 60_000) {
    throw new HttpError(409, "The student has not provided a suitable session time.");
  }
  const teachingMode = requirement.teachingMode === "EITHER"
    ? tutor.teachingModes.includes("ONLINE") ? "ONLINE" : "OFFLINE"
    : requirement.teachingMode;
  const scheduledStart = slot.startAt;
  const scheduledEnd = new Date(scheduledStart.getTime() + requirement.durationMinutes * 60_000);
  if (scheduledStart <= new Date()) {
    throw new HttpError(409, "This teaching request's scheduled start time has passed.");
  }
  const dbSession = await mongoose.startSession();
  let appointment;
  try {
    await dbSession.withTransaction(async () => {
      const tutorLock = await Tutor.updateOne({
        _id: tutor._id,
        applicationStatus: "APPROVED",
        verificationStatus: "APPROVED",
        profileStatus: "ACTIVE",
        acceptingRequests: true,
      }, { $inc: { appointmentLockVersion: 1 } }, { session: dbSession });
      const studentLock = await Student.updateOne(
        { _id: requirement.studentId },
        { $inc: { appointmentLockVersion: 1 } },
        { session: dbSession }
      );
      if (tutorLock.matchedCount !== 1 || studentLock.matchedCount !== 1) {
        throw new HttpError(409, "You are no longer accepting teaching requests.");
      }
      if (await hasActiveTutorCommitment(tutor._id, dbSession)) {
        throw new HttpError(409, "You are already committed to an active appointment.");
      }
      const currentTutor = await Tutor.findById(tutor._id).session(dbSession);
      if (
        !currentTutor ||
        !currentTutor.teachingModes.includes(teachingMode) ||
        !tutorMatchesRequirement(currentTutor, requirement, requirement.topicId?.name)
      ) {
        throw new HttpError(409, "Tutor eligibility changed before the request could be accepted.");
      }
      if (teachingMode === "OFFLINE") {
        const tutorFix = req.body?.locationFix;
        const studentCoordinates =
          requirement.location?.coordinates?.coordinates;
        validateOfflineAcceptanceLocation(tutorFix, studentCoordinates);
      }
      const hourlyRatePaise = currentTutor.pricing.hourlyRatePaise;
      const amountPaise = Math.round(
        hourlyRatePaise * requirement.durationMinutes / 60
      );
      if (
        !Number.isSafeInteger(amountPaise) ||
        amountPaise < 1 ||
        amountPaise > requirement.budget.maxAmountPaise
      ) {
        throw new HttpError(409, "Tutor's current price exceeds the student's budget.");
      }
      const claimedRequirement = await LearningRequirement.findOneAndUpdate(
        { _id: requirement._id, status: "ACTIVE" },
        { $set: { status: "MATCHED" } },
        { new: true, session: dbSession }
      );
      if (!claimedRequirement) {
        throw new HttpError(409, "Another tutor has already accepted this request.");
      }
      const conflict = await Appointment.exists({
        status: { $in: ACTIVE_APPOINTMENT_STATES },
        scheduledStart: { $lt: scheduledEnd },
        scheduledEnd: { $gt: scheduledStart },
        $or: [
          { tutorId: currentTutor._id },
          { studentId: requirement.studentId },
        ],
      }).session(dbSession);
      if (conflict) {
        throw new HttpError(409, "This session time conflicts with another appointment.");
      }
      const created = await Appointment.create([{
        studentId: requirement.studentId,
        tutorId: currentTutor._id,
        requirementId: requirement._id,
        scheduledStart,
        scheduledEnd,
        durationMinutes: requirement.durationMinutes,
        teachingMode,
        location: teachingMode === "OFFLINE"
          ? {
            city: requirement.location?.city,
            state: requirement.location?.state,
            country: requirement.location?.country,
            address: requirement.location?.address,
            coordinates: requirement.location?.coordinates,
            coordinatesCapturedAt:
              requirement.location?.coordinatesCapturedAt,
          }
          : undefined,
        hourlyRatePaise,
        amountPaise,
        currency: requirement.budget.currency,
        status: "ACCEPTED",
      }], { session: dbSession });
      appointment = created[0];
      const session = await createSessionForAppointment(appointment, dbSession);
      appointment.sessionId = session._id;
      await appointment.save({ session: dbSession });
      await notify({
        userId: currentTutor.userId,
        type: "APPOINTMENT_CONFIRMED",
        title: "Teaching request accepted",
        message: "Your appointment is scheduled. Add an online meeting link if needed, then start the session at the scheduled time.",
        relatedEntityType: "APPOINTMENT",
        relatedEntityId: appointment._id,
        session: dbSession,
      });
      const student = await Student.findById(requirement.studentId).session(dbSession);
      if (!student) throw new HttpError(409, "Student profile is unavailable.");
      await notify({
        userId: student.userId,
        type: "APPOINTMENT_ACCEPTED",
        title: "A tutor accepted your request",
        message: "Your appointment is scheduled. The tutor will add session details before it starts; payment is due after the session.",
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

router.post("/:id/close", requireAuth, async (req, res) => {
  const student = await studentProfile(req.user.id);
  const requirement = await LearningRequirement.findOne({
    _id: idParam(req.params.id),
    studentId: student._id,
  });
  if (!requirement) {
    throw new HttpError(404, "Learning requirement not found.");
  }
  if (!["ACTIVE", "MATCHED"].includes(requirement.status)) {
    throw new HttpError(409, "This requirement can no longer be closed.");
  }
  requirement.status = "CLOSED";
  await requirement.save();
  res.json({ requirement });
});

router.get("/:id/matches", requireAuth, async (req, res) => {
  const student = await studentProfile(req.user.id);
  const requirement = await LearningRequirement.findOne({
    _id: idParam(req.params.id),
    studentId: student._id,
    status: { $in: ["ACTIVE", "MATCHED"] },
  }).populate("topicId", "name");
  if (!requirement) {
    throw new HttpError(404, "Active learning requirement not found.");
  }

  const filter = {
    applicationStatus: "APPROVED",
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    acceptingRequests: true,
    "expertise.subjectId": requirement.subjectId,
    "pricing.currency": requirement.budget.currency,
  };
  const committedTutorIds = await Appointment.distinct(
    "tutorId",
    activeTutorCommitmentFilter()
  );
  if (committedTutorIds.length) {
    filter._id = { $nin: committedTutorIds };
  }
  const requiredMode = requirement.teachingMode;
  const studentCoordinates = requirement.location?.coordinates?.coordinates;
  const cityPattern = requirement.location?.city
    ? new RegExp(
      `^${requirement.location.city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "i"
    )
    : null;
  const findTutors = query => Tutor.find(query)
    .select("-reviewedBy -rejectionReason")
    .populate("userId", "name")
    .populate("expertise.subjectId", "name")
    .populate("expertise.topicIds", "name")
    .limit(50)
    .lean();
  const tutorQueries = [];
  if (requiredMode !== "OFFLINE") {
    tutorQueries.push(findTutors({ ...filter, teachingModes: "ONLINE" }));
  }
  if (requiredMode !== "ONLINE") {
    if (studentCoordinates) {
      tutorQueries.push(findTutors({
        ...filter,
        teachingModes: "OFFLINE",
        "location.coordinates": {
          $near: {
            $geometry: requirement.location.coordinates,
            $maxDistance: 50_000,
          },
        },
      }));
      if (cityPattern) {
        tutorQueries.push(findTutors({
          ...filter,
          teachingModes: "OFFLINE",
          "location.coordinates": { $exists: false },
          "location.city": cityPattern,
        }));
      }
    } else if (cityPattern) {
      tutorQueries.push(findTutors({
        ...filter,
        teachingModes: "OFFLINE",
        "location.city": cityPattern,
      }));
    }
  }
  const tutorGroups = await Promise.all(tutorQueries);
  const tutors = [...new Map(
    tutorGroups.flat().map(tutor => [String(tutor._id), tutor])
  ).values()];
  const eligibleTutors = tutors
    .filter(tutor => tutorMatchesRequirement(
      tutor,
      requirement,
      requirement.topicId?.name
    ))
    .map(tutor => {
      const estimatedAmountPaise = Math.round(
        (tutor.pricing.hourlyRatePaise * requirement.durationMinutes) / 60
      );
      const tutorCoordinates = tutor.location?.coordinates?.coordinates;
      const hasInPersonMode =
        requirement.teachingMode !== "ONLINE" &&
        tutor.teachingModes.includes("OFFLINE");
      return {
        ...tutor,
        estimatedAmountPaise,
        distanceMeters: hasInPersonMode && studentCoordinates && tutorCoordinates
          ? Math.round(distanceMeters(studentCoordinates, tutorCoordinates))
          : null,
        approximateCoordinates: hasInPersonMode && tutorCoordinates
          ? approximatePoint(tutorCoordinates)
          : null,
      };
    })
    .filter(tutor =>
      tutor.estimatedAmountPaise <= requirement.budget.maxAmountPaise
    )
    .sort((left, right) =>
      (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
        (right.distanceMeters ?? Number.MAX_SAFE_INTEGER) ||
      right.ratingAverage - left.ratingAverage ||
      right.reviewCount - left.reviewCount
    )
    .slice(0, 20);

  let routeEtaAvailable = false;
  if (
    requirement.teachingMode !== "ONLINE" &&
    studentCoordinates &&
    eligibleTutors.some(tutor =>
      tutor.teachingModes.includes("OFFLINE") &&
      tutor.location?.coordinates?.coordinates
    )
  ) {
    try {
      const baseUrl = process.env.OSRM_BASE_URL?.replace(/\/+$/, "");
      if (baseUrl) {
        const routedTutors = eligibleTutors.filter(
          tutor => tutor.teachingModes.includes("OFFLINE") &&
            tutor.location?.coordinates?.coordinates
        );
        const coordinates = [
          studentCoordinates,
          ...routedTutors.map(tutor => tutor.location.coordinates.coordinates),
        ];
        const destinations = routedTutors.map((_, index) => index + 1).join(";");
        const url = `${baseUrl}/table/v1/driving/${coordinates
          .map(([longitude, latitude]) => `${longitude},${latitude}`)
          .join(";")}?sources=0&destinations=${destinations}&annotations=duration`;
        const response = await fetch(url, {
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) {
          throw new Error(`Routing service returned HTTP ${response.status}.`);
        }
        const routeData = await response.json();
        const durations = routeData?.durations?.[0];
        if (
          routeData.code !== "Ok" ||
          !Array.isArray(durations) ||
          durations.length !== routedTutors.length
        ) {
          throw new Error("Routing service returned an incomplete route table.");
        }
        routedTutors.forEach((tutor, index) => {
          const seconds = durations[index];
          if (Number.isFinite(seconds) && seconds >= 0) {
            tutor.etaMinutes = Math.ceil(seconds / 60);
            tutor.withinFifteenMinutes = tutor.etaMinutes <= 15;
          }
        });
        routeEtaAvailable = true;
        eligibleTutors.sort((left, right) =>
          (left.etaMinutes ?? Number.MAX_SAFE_INTEGER) -
            (right.etaMinutes ?? Number.MAX_SAFE_INTEGER) ||
          (left.distanceMeters ?? Number.MAX_SAFE_INTEGER) -
            (right.distanceMeters ?? Number.MAX_SAFE_INTEGER) ||
          right.ratingAverage - left.ratingAverage
        );
      }
    } catch {
      console.error("Driving ETA lookup failed; showing distance-ranked matches.");
    }
  }

  const matches = eligibleTutors.map(tutor => {
    const {
      location,
      ...publicTutor
    } = tutor;
    return {
      ...publicTutor,
      location: {
        city: location?.city,
      },
      etaMinutes: tutor.etaMinutes ?? null,
      withinFifteenMinutes: tutor.withinFifteenMinutes ?? false,
    };
  });
  res.json({
    matches,
    etaAvailable: routeEtaAvailable,
    etaType: routeEtaAvailable ? "DRIVING_NO_LIVE_TRAFFIC" : "APPROXIMATE_DISTANCE",
    locationAvailable: Boolean(studentCoordinates),
  });
});

export default router;
