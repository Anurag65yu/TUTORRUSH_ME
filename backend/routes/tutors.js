import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import {
  HttpError,
  idParam,
  pageOptions,
} from "../utils/http.js";
import express from "express";
import mongoose from "mongoose";
import Subject from "../models/Subject.js";
import Topic from "../models/Topic.js";
import Tutor from "../models/Tutor.js";
import User from "../models/User.js";

const router = express.Router();
const tutorFields = [
  "bio",
  "qualifications",
  "expertise",
  "experienceYears",
  "teachingModes",
  "pricing",
  "availability",
  "location",
];

function pick(source, fields) {
  return Object.fromEntries(
    fields.filter(field => Object.hasOwn(source || {}, field))
      .map(field => [field, source[field]])
  );
}

async function validateExpertise(expertise) {
  if (
    !Array.isArray(expertise) ||
    expertise.some(entry => !entry || typeof entry !== "object" || Array.isArray(entry))
  ) {
    throw new HttpError(400, "expertise must be an array.");
  }
  const topicIds = expertise.flatMap(item => item.topicIds || []);
  const subjectIds = expertise.map(item => item.subjectId);
  if (
    subjectIds.some(id => !mongoose.isValidObjectId(id)) ||
    topicIds.some(id => !mongoose.isValidObjectId(id))
  ) {
    throw new HttpError(400, "Expertise contains an invalid catalogue ID.");
  }

  const [subjects, topics] = await Promise.all([
    Subject.countDocuments({ _id: { $in: subjectIds }, isActive: true }),
    Topic.find({ _id: { $in: topicIds }, isActive: true })
      .select("_id subjectId")
      .lean(),
  ]);
  if (subjects !== new Set(subjectIds.map(String)).size) {
    throw new HttpError(400, "Every expertise subject must be active.");
  }
  const parentByTopic = new Map(topics.map(topic => [
    topic._id.toString(),
    topic.subjectId.toString(),
  ]));
  for (const entry of expertise) {
    if ((entry.topicIds || []).some(
      id => parentByTopic.get(String(id)) !== String(entry.subjectId)
    )) {
      throw new HttpError(400, "Each selected topic must belong to its subject.");
    }
  }
}

router.get("/", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const filter = { verificationStatus: "APPROVED", profileStatus: "ACTIVE" };
  if (req.query.subjectId) {
    filter["expertise.subjectId"] = idParam(req.query.subjectId);
  }
  if (req.query.topicId) {
    filter["expertise.topicIds"] = idParam(req.query.topicId);
  }
  if (req.query.teachingMode) {
    if (!["ONLINE", "OFFLINE"].includes(req.query.teachingMode)) {
      throw new HttpError(400, "Invalid teachingMode.");
    }
    filter.teachingModes = req.query.teachingMode;
  }
  if (req.query.city) {
    filter["location.city"] = new RegExp(
      `^${String(req.query.city).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
      "i"
    );
  }
  if (req.query.maxRatePaise !== undefined) {
    const max = Number(req.query.maxRatePaise);
    if (!Number.isSafeInteger(max) || max < 1) {
      throw new HttpError(400, "maxRatePaise must be a positive integer.");
    }
    filter["pricing.hourlyRatePaise"] = { $lte: max };
  }

  const [profiles, total] = await Promise.all([
    Tutor.find(filter)
      .select("-reviewedBy -rejectionReason -location.coordinates")
      .populate("userId", "name")
      .populate("expertise.subjectId", "name")
      .sort({ ratingAverage: -1, reviewCount: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Tutor.countDocuments(filter),
  ]);
  res.json({ profiles, page, limit, total });
});

router.get("/profile", requireAuth, async (req, res) => {
  const profile = await Tutor.findOne({ userId: req.user.id });
  res.json({ profile });
});

router.put(
  "/profile",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const update = pick(req.body, tutorFields);
    if (!Object.keys(update).length) {
      throw new HttpError(400, "Provide at least one tutor profile field.");
    }
    if (update.expertise) {
      await validateExpertise(update.expertise);
    }
    if (update.availability && !update.availability.timeZone) {
      throw new HttpError(
        400,
        "availability.timeZone is required when updating tutor availability."
      );
    }

    const profile = await Tutor.findOneAndUpdate(
      { userId: req.user.id },
      { $set: update, $setOnInsert: { userId: req.user.id } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    await User.updateOne(
      { _id: req.user.id },
      { $addToSet: { roles: "TUTOR" } }
    );
    res.json({ profile });
  }
);

router.get("/nearby", async (req, res) => {
  const latitude = Number(req.query.latitude);
  const longitude = Number(req.query.longitude);
  const maxDistanceMeters = Number(req.query.maxDistanceMeters || 25000);
  if (
    !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
    !Number.isFinite(maxDistanceMeters) || maxDistanceMeters < 1 ||
    maxDistanceMeters > 100000
  ) {
    throw new HttpError(400, "Valid coordinates and maxDistanceMeters are required.");
  }
  const { limit } = pageOptions(req.query);
  const [profiles] = await Tutor.aggregate([
    {
      $geoNear: {
        near: { type: "Point", coordinates: [longitude, latitude] },
        distanceField: "distanceMeters",
        maxDistance: maxDistanceMeters,
        query: { verificationStatus: "APPROVED", profileStatus: "ACTIVE" },
        spherical: true,
      },
    },
    { $limit: limit },
    {
      $project: {
        reviewedBy: 0,
        rejectionReason: 0,
        "location.coordinates": 0,
      },
    },
  ]);
  const userIds = profiles.map(profile => profile.userId);
  const users = await User.find({ _id: { $in: userIds } }).select("name").lean();
  const names = new Map(users.map(user => [user._id.toString(), user.name]));
  res.json({
    profiles: profiles.map(profile => ({
      ...profile,
      userId: { _id: profile.userId, name: names.get(String(profile.userId)) },
    })),
  });
});

router.get("/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const profile = await Tutor.findOne({
    _id: id,
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
  })
    .select("-reviewedBy -rejectionReason -location.coordinates")
    .populate("userId", "name");
  if (!profile) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  res.json({ profile });
});

export default router;
