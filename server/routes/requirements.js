const express = require("express");
const mongoose = require("mongoose");
const LearningRequirement = require("../models/LearningRequirement");
const Student = require("../models/Student");
const Subject = require("../models/Subject");
const Topic = require("../models/Topic");
const Tutor = require("../models/Tutor");
const { requireAuth, requireVerifiedEmail } = require("../middleware/auth");
const {
  HttpError,
  idParam,
  pageOptions,
  parseISODateTime,
} = require("../utils/http");

const router = express.Router();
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
  const hasTopic = body.topicId != null;
  const hasCustomTopic =
    typeof body.customTopic === "string" && body.customTopic.trim().length > 0;
  if (hasTopic === hasCustomTopic) {
    throw new HttpError(400, "Provide exactly one of topicId or customTopic.");
  }
  await validateCatalogue(body.subjectId, body.topicId);
  validatePreferredSlots(body.preferredTimeSlots);
  const requirement = await LearningRequirement.create({
    ...pick(body, editableFields),
    studentId: student._id,
  });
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
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    LearningRequirement.countDocuments(filter),
  ]);
  res.json({ requirements, page, limit, total });
});

router.get("/:id", requireAuth, async (req, res) => {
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
  });
  if (!requirement) {
    throw new HttpError(404, "Active learning requirement not found.");
  }

  const filter = {
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    "expertise.subjectId": requirement.subjectId,
    "pricing.currency": requirement.budget.currency,
  };
  const requiredMode = requirement.teachingMode;
  if (requiredMode !== "EITHER") {
    filter.teachingModes = requiredMode;
  }
  if (requirement.topicId) {
    filter["expertise.topicIds"] = requirement.topicId;
  } else {
    filter["expertise.customTopics"] = new RegExp(
      `^${requirement.customTopic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "i"
    );
  }

  if (requirement.teachingMode === "OFFLINE" && requirement.location?.city) {
    filter["location.city"] = new RegExp(
      `^${requirement.location.city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "i"
    );
  }

  const tutors = await Tutor.find(filter)
    .select("-reviewedBy -rejectionReason -location.coordinates")
    .populate("userId", "name")
    .lean();
  const matches = tutors
    .filter(tutor => matchesPreferredSlots(tutor, requirement.preferredTimeSlots))
    .map(tutor => ({
      ...tutor,
      estimatedAmountPaise: Math.round(
        (tutor.pricing.hourlyRatePaise * requirement.durationMinutes) / 60
      ),
    }))
    .filter(tutor =>
      tutor.estimatedAmountPaise <= requirement.budget.maxAmountPaise
    )
    .sort((left, right) =>
      right.ratingAverage - left.ratingAverage ||
      right.reviewCount - left.reviewCount ||
      left.pricing.hourlyRatePaise - right.pricing.hourlyRatePaise
    );
  res.json({ matches });
});

function matchesPreferredSlots(tutor, preferredSlots) {
  if (!preferredSlots?.length) return true;
  const weeklySlots = tutor.availability?.weeklySlots || [];
  const timeZone = tutor.availability?.timeZone;
  if (!timeZone || !weeklySlots.length) return false;

  return preferredSlots.some(preferred => {
    const startParts = zonedDayAndMinute(preferred.startAt, timeZone);
    const endParts = zonedDayAndMinute(preferred.endAt, timeZone);
    if (
      startParts.dayOfWeek !== endParts.dayOfWeek ||
      endParts.minute <= startParts.minute
    ) {
      return false;
    }
    const startTime = minutesToTime(startParts.minute);
    const endTime = minutesToTime(endParts.minute);
    return weeklySlots.some(slot =>
      slot.dayOfWeek === startParts.dayOfWeek &&
      slot.startTime <= startTime &&
      slot.endTime >= endTime
    );
  });
}

function zonedDayAndMinute(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const dayNumbers = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    dayOfWeek: dayNumbers[values.weekday],
    minute: Number(values.hour) * 60 + Number(values.minute),
  };
}

function minutesToTime(minutes) {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

module.exports = router;
