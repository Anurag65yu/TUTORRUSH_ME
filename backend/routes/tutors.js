import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import { notify } from "../utils/notifications.js";
import {
  publicIdentityDocument,
  publicQualification,
} from "../utils/qualifications.js";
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
import Appointment from "../models/Appointment.js";
import {
  activeTutorCommitmentFilter,
  hasActiveTutorCommitment,
} from "../services/appointmentLifecycle.js";
import {
  validateCoordinates,
  validateFreshLocation,
  validateLocationAccuracy,
} from "../utils/location.js";

const router = express.Router();
const tutorFields = [
  "bio",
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
    expertise.some(entry =>
      !entry ||
      typeof entry !== "object" ||
      Array.isArray(entry) ||
      (entry.topicIds !== undefined && !Array.isArray(entry.topicIds)) ||
      (entry.customTopics !== undefined && (
        !Array.isArray(entry.customTopics) ||
        entry.customTopics.length > 20 ||
        entry.customTopics.some(topic =>
          typeof topic !== "string" || !topic.trim() || topic.trim().length > 100
        )
      ))
    )
  ) {
    throw new HttpError(400, "Expertise must contain valid subjects and teaching topics.");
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
  const filter = {
    applicationStatus: "APPROVED",
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    acceptingRequests: true,
    "pricing.hourlyRatePaise": { $gt: 0 },
  };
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
    filter["pricing.hourlyRatePaise"] = { $gt: 0, $lte: max };
  }

  const committedTutorIds = await Appointment.distinct(
    "tutorId",
    activeTutorCommitmentFilter()
  );
  if (committedTutorIds.length) {
    filter._id = { $nin: committedTutorIds };
  }
  const [profiles, total] = await Promise.all([
    Tutor.find(filter)
      .select("-reviewedBy -rejectionReason -location.coordinates")
      .populate("userId", "name")
      .populate("expertise.subjectId", "name")
      .populate("expertise.topicIds", "name")
      .sort({ ratingAverage: -1, reviewCount: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Tutor.countDocuments(filter),
  ]);
  res.json({ profiles, page, limit, total });
});

router.get("/profile", requireAuth, async (req, res) => {
  const profile = await Tutor.findOne({ userId: req.user.id })
    .select([
      "+identityDocument.reference",
      "+identityDocument.name",
      "+identityDocument.mimeType",
      "+identityDocument.sizeBytes",
      "+identityDocument.uploadedAt",
      "+qualifications.documentReference",
      "+qualifications.documentName",
      "+qualifications.documentMimeType",
      "+qualifications.documentSizeBytes",
      "+qualifications.documentUploadedAt",
    ].join(" "))
    .populate("userId", "name phone emailVerified")
    .populate("expertise.subjectId", "name")
    .populate("expertise.topicIds", "name");
  if (!profile) {
    res.json({ profile: null });
    return;
  }
  const profileData = profile.toObject();
  profileData.qualifications = profileData.qualifications.map(publicQualification);
  profileData.identityDocument = publicIdentityDocument(profileData.identityDocument);
  profileData.isCommitted = await hasActiveTutorCommitment(profile._id);
  res.json({ profile: profileData });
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
    if (update.location) validateCoordinates(update.location);
    const existingProfile = await Tutor.findOne({ userId: req.user.id })
      .select("applicationStatus");
    if (
      existingProfile &&
      existingProfile.applicationStatus !== "DRAFT" &&
      existingProfile.applicationStatus !== "APPROVED"
    ) {
      throw new HttpError(409, "Your professional profile is locked while your application is under review or after rejection.");
    }
    if (
      existingProfile?.applicationStatus === "APPROVED" &&
      Object.keys(update).some(field => field !== "bio")
    ) {
      throw new HttpError(409, "Approved teaching details are locked. Only your bio can be updated.");
    }
    const profile = await Tutor.findOneAndUpdate(
      { userId: req.user.id },
      {
        $set: update,
        $setOnInsert: {
          userId: req.user.id,
          applicationStatus: "DRAFT",
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).select([
      "+identityDocument.reference",
      "+identityDocument.name",
      "+identityDocument.mimeType",
      "+identityDocument.sizeBytes",
      "+identityDocument.uploadedAt",
      "+qualifications.documentReference",
      "+qualifications.documentName",
      "+qualifications.documentMimeType",
      "+qualifications.documentSizeBytes",
      "+qualifications.documentUploadedAt",
    ].join(" "));
    await User.updateOne(
      { _id: req.user.id },
      { $addToSet: { roles: "TUTOR" } }
    );
    const profileData = profile.toObject();
    profileData.qualifications = profileData.qualifications.map(publicQualification);
    profileData.identityDocument = publicIdentityDocument(profileData.identityDocument);
    res.json({ profile: profileData });
  }
);

router.patch(
  "/profile/accepting-requests",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    if (typeof req.body?.acceptingRequests !== "boolean") {
      throw new HttpError(400, "acceptingRequests must be a boolean.");
    }
    const dbSession = await mongoose.startSession();
    let acceptingRequests;
    try {
      await dbSession.withTransaction(async () => {
        const tutor = await Tutor.findOne({
          userId: req.user.id,
          applicationStatus: "APPROVED",
          verificationStatus: "APPROVED",
          profileStatus: "ACTIVE",
        }).session(dbSession);
        if (!tutor) {
          throw new HttpError(403, "Only approved active tutors can change request availability.");
        }
        const lock = await Tutor.updateOne(
          {
            _id: tutor._id,
            applicationStatus: "APPROVED",
            verificationStatus: "APPROVED",
            profileStatus: "ACTIVE",
          },
          { $inc: { appointmentLockVersion: 1 } },
          { session: dbSession }
        );
        if (lock.matchedCount !== 1) {
          throw new HttpError(409, "Tutor availability changed; refresh and retry.");
        }
        if (
          req.body.acceptingRequests &&
          (!Number.isSafeInteger(tutor.pricing?.hourlyRatePaise) ||
            tutor.pricing.hourlyRatePaise < 1)
        ) {
          throw new HttpError(
            409,
            "Set your hourly rate in My Pricing before accepting new requests."
          );
        }
        if (
          req.body.acceptingRequests &&
          await hasActiveTutorCommitment(tutor._id, dbSession)
        ) {
          throw new HttpError(
            409,
            "You cannot accept new requests while an active appointment or payment is pending."
          );
        }
        const update = await Tutor.updateOne(
          { _id: tutor._id },
          { $set: { acceptingRequests: req.body.acceptingRequests } },
          { session: dbSession }
        );
        if (update.modifiedCount !== 1 && tutor.acceptingRequests !== req.body.acceptingRequests) {
          throw new HttpError(409, "Tutor availability could not be updated.");
        }
        acceptingRequests = req.body.acceptingRequests;
      });
    } finally {
      await dbSession.endSession();
    }
    res.json({ acceptingRequests });
  }
);

router.post(
  "/profile/application",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const serviceAreaLocation = req.body?.serviceAreaLocation;
    if (serviceAreaLocation !== undefined) {
      validateLocationAccuracy(serviceAreaLocation?.accuracyMeters);
      validateFreshLocation(
        serviceAreaLocation,
        serviceAreaLocation?.capturedAt
      );
    }
    const [tutor, user] = await Promise.all([
      Tutor.findOne({ userId: req.user.id })
      .select([
        "+identityDocument.reference",
        "+qualifications.documentReference",
        "+qualifications.documentName",
        "+qualifications.documentMimeType",
        "+qualifications.documentSizeBytes",
        "+qualifications.documentUploadedAt",
      ].join(" ")),
      User.findById(req.user.id).select("name phone emailVerified").lean(),
    ]);
    if (!tutor) {
      throw new HttpError(409, "Complete your tutor profile before applying.");
    }
    if (
      !user?.emailVerified ||
      typeof user.name !== "string" ||
      user.name.trim().length < 2 ||
      !/^[6-9]\d{9}$/.test(user.phone || "")
    ) {
      throw new HttpError(409, "Verify your email and add your full name and valid 10-digit mobile number before applying.");
    }
    if (tutor.applicationStatus !== "DRAFT") {
      throw new HttpError(409, "This tutor application has already been submitted and cannot be resubmitted.");
    }
    if (!tutor.identityDocument?.reference) {
      throw new HttpError(400, "Upload one government-issued identity document before applying.");
    }
    if (
      !tutor.bio?.trim() ||
      tutor.bio.trim().length < 30 ||
      !Number.isFinite(tutor.experienceYears) ||
      !tutor.teachingModes?.length ||
      !tutor.location?.city?.trim()
    ) {
      throw new HttpError(409, "Complete your profile with a city, teaching mode, introduction, and experience before applying.");
    }

    const expertise = req.body?.expertise;
    await validateExpertise(expertise);
    if (!expertise.length) {
      throw new HttpError(400, "Select at least one subject to teach.");
    }
    const selectedSubjects = await Subject.find({
      _id: { $in: expertise.map(entry => entry.subjectId) },
      isActive: true,
    }).select("name").lean();
    const selectedSubjectNames = new Set(
      selectedSubjects.map(subject => subject.name.trim().toLowerCase())
    );
    if (tutor.qualifications.some(
      qualification => !selectedSubjectNames.has(qualification.subject?.trim().toLowerCase())
    )) {
      throw new HttpError(
        400,
        "Each qualification must support one of the subjects selected for your application."
      );
    }

    if (expertise.some(entry =>
      !entry.topicIds?.length && !entry.customTopics?.length
    )) {
      throw new HttpError(400, "Add at least one teaching topic for every selected subject.");
    }
    if (!tutor.qualifications.length) {
      throw new HttpError(400, "Add at least one qualification before applying.");
    }
    if (tutor.qualifications.some(qualification =>
      !qualification.institution?.trim() ||
      !qualification.subject?.trim() ||
      !Number.isInteger(qualification.year) ||
      !qualification.documentReference
    )) {
      throw new HttpError(400, "Every qualification must include its teaching subject, institution, passing year, and supporting document.");
    }

    tutor.expertise = expertise;
    if (serviceAreaLocation) {
      tutor.location.coordinates = serviceAreaLocation.coordinates;
    }
    tutor.applicationStatus = "SUBMITTED";
    tutor.applicationSubmittedAt = new Date();
    tutor.verificationStatus = "PENDING";
    tutor.profileStatus = "DRAFT";
    tutor.rejectionReason = undefined;
    tutor.reviewedBy = undefined;
    tutor.reviewedAt = undefined;
    await tutor.save();
    const admins = await User.find({ roles: "ADMIN", accountStatus: "ACTIVE" })
      .select("_id")
      .lean();
    await Promise.all(admins.map(admin => notify({
      userId: admin._id,
      type: "TUTOR_VERIFICATION",
      title: "Tutor application submitted",
      message: "A tutor has submitted a teaching application for review.",
      relatedEntityType: "TUTOR",
      relatedEntityId: tutor._id,
    })));
    res.status(201).json({ applicationStatus: tutor.applicationStatus });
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
  const committedTutorIds = await Appointment.distinct(
    "tutorId",
    activeTutorCommitmentFilter()
  );
  const [profiles] = await Tutor.aggregate([
    {
      $geoNear: {
        near: { type: "Point", coordinates: [longitude, latitude] },
        distanceField: "distanceMeters",
        maxDistance: maxDistanceMeters,
        query: {
          applicationStatus: "APPROVED",
          verificationStatus: "APPROVED",
          profileStatus: "ACTIVE",
          acceptingRequests: true,
          "pricing.hourlyRatePaise": { $gt: 0 },
          ...(committedTutorIds.length
            ? { _id: { $nin: committedTutorIds } }
            : {}),
        },
        spherical: true,
      },
    },
    { $limit: limit },
    {
      $project: {
        reviewedBy: 0,
        rejectionReason: 0,
        "location.coordinates": 0,
        "identityDocument.reference": 0,
        "identityDocument.name": 0,
        "identityDocument.mimeType": 0,
        "identityDocument.sizeBytes": 0,
        "identityDocument.uploadedAt": 0,
        "qualifications.documentReference": 0,
        "qualifications.documentName": 0,
        "qualifications.documentMimeType": 0,
        "qualifications.documentSizeBytes": 0,
        "qualifications.documentUploadedAt": 0,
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
  if (await hasActiveTutorCommitment(id)) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  const profile = await Tutor.findOne({
    _id: id,
    applicationStatus: "APPROVED",
    verificationStatus: "APPROVED",
    profileStatus: "ACTIVE",
    acceptingRequests: true,
    "pricing.hourlyRatePaise": { $gt: 0 },
  })
    .select("-reviewedBy -rejectionReason -location.coordinates")
    .populate("userId", "name")
    .populate("expertise.subjectId", "name")
    .populate("expertise.topicIds", "name");
  if (!profile) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  res.json({ profile });
});

export default router;
