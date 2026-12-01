import { requireAuth, requireRoles } from "../middleware/auth.js";
import { notify } from "../utils/notifications.js";
import {
  HttpError,
  idParam,
  pageOptions,
  parseISODateTime,
} from "../utils/http.js";
import { startRefund } from "../services/payments.js";
import { getPrivateDocumentsBucket } from "../utils/supabaseStorage.js";
import {
  publicIdentityDocument,
  publicQualification,
} from "../utils/qualifications.js";
import express from "express";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import LearningRequirement from "../models/LearningRequirement.js";
import Review from "../models/Review.js";
import Session from "../models/Session.js";
import Student from "../models/Student.js";
import Subject from "../models/Subject.js";
import Tutor from "../models/Tutor.js";
import Topic from "../models/Topic.js";
import User from "../models/User.js";
import Payment from "../models/Payment.js";
import WithdrawalRequest from "../models/WithdrawalRequest.js";
import { decryptPayoutDetails } from "../services/payoutDetails.js";

const router = express.Router();
router.use(requireAuth, requireRoles("ADMIN"));

function applicationStatusOf(tutor) {
  return tutor.applicationStatus || (
    tutor.verificationStatus === "APPROVED"
      ? "APPROVED"
      : tutor.verificationStatus === "REJECTED"
        ? "REJECTED"
        : "SUBMITTED"
  );
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function sessionDateRange(query) {
  const range = {};
  for (const [field, boundary] of [["from", "$gte"], ["to", "$lte"]]) {
    const value = query[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new HttpError(400, `${field} must be a date in YYYY-MM-DD format.`);
    }
    const date = new Date(`${value}T${field === "to" ? "23:59:59.999" : "00:00:00.000"}Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      throw new HttpError(400, `${field} must be a valid date.`);
    }
    range[boundary] = date;
  }
  if (range.$gte && range.$lte && range.$gte > range.$lte) {
    throw new HttpError(400, "from must not be after to.");
  }
  return range;
}

const sessionPopulations = [
  {
    path: "studentId",
    select: "userId",
    populate: { path: "userId", select: "name" },
  },
  {
    path: "tutorId",
    select: "userId",
    populate: { path: "userId", select: "name" },
  },
  {
    path: "appointmentId",
    select: "requirementId scheduledStart scheduledEnd durationMinutes",
    populate: {
      path: "requirementId",
      select: "subjectId topicId customTopic",
      populate: [
        { path: "subjectId", select: "name" },
        { path: "topicId", select: "name" },
      ],
    },
  },
];

router.get("/overview", async (req, res) => {
  const [
    students,
    tutors,
    pendingTutors,
    approvedTutors,
    rejectedTutors,
    appointments,
    pendingAppointments,
    completedAppointments,
    recentAppointments,
  ] = await Promise.all([
    Student.countDocuments(),
    Tutor.countDocuments(),
    Tutor.countDocuments({
      $or: [
        { applicationStatus: { $in: ["SUBMITTED", "INTERVIEW_SCHEDULED", "INTERVIEW_COMPLETED"] } },
        { applicationStatus: { $exists: false }, verificationStatus: "PENDING" },
      ],
    }),
    Tutor.countDocuments({
      verificationStatus: "APPROVED",
      applicationStatus: { $ne: "REMOVED" },
    }),
    Tutor.countDocuments({ verificationStatus: "REJECTED" }),
    Appointment.countDocuments(),
    Appointment.countDocuments({ status: "PENDING" }),
    Appointment.countDocuments({ status: "COMPLETED" }),
    Appointment.find()
      .sort({ createdAt: -1 })
      .limit(5)
      .populate({
        path: "studentId",
        select: "userId",
        populate: { path: "userId", select: "name" },
      })
      .populate({
        path: "tutorId",
        select: "userId",
        populate: { path: "userId", select: "name" },
      })
      .populate({
        path: "requirementId",
        select: "subjectId customTopic",
        populate: { path: "subjectId", select: "name" },
      })
      .lean(),
  ]);
  res.json({
    stats: {
      students,
      tutors,
      pendingTutors,
      approvedTutors,
      rejectedTutors,
      appointments,
      pendingAppointments,
      completedAppointments,
    },
    recentAppointments,
  });
});

router.get("/sessions", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const allowedStatuses = ["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"];
  if (req.query.status && !allowedStatuses.includes(req.query.status)) {
    throw new HttpError(400, "Invalid session status.");
  }
  if (
    req.query.excludeLive !== undefined &&
    !["true", "false"].includes(req.query.excludeLive)
  ) {
    throw new HttpError(400, "excludeLive must be true or false.");
  }

  const conditions = [];
  if (req.query.status) conditions.push({ status: req.query.status });
  else if (req.query.excludeLive === "true") {
    conditions.push({ status: { $ne: "IN_PROGRESS" } });
  }
  const dateRange = sessionDateRange(req.query);
  if (Object.keys(dateRange).length) {
    conditions.push({
      $or: [
        { actualStart: dateRange },
        { actualStart: { $exists: false }, scheduledStart: dateRange },
      ],
    });
  }

  if (req.query.q !== undefined) {
    if (typeof req.query.q !== "string" || req.query.q.trim().length > 100) {
      throw new HttpError(400, "q must be 100 characters or fewer.");
    }
    const queryText = req.query.q.trim();
    if (queryText) {
      const regex = new RegExp(escapeRegex(queryText), "i");
      const [users, subjects, topics, customRequirements] = await Promise.all([
        User.find({ name: regex }).select("_id").lean(),
        Subject.find({ name: regex }).select("_id").lean(),
        Topic.find({ name: regex }).select("_id").lean(),
        LearningRequirement.find({ customTopic: regex }).distinct("_id"),
      ]);
      const userIds = users.map(user => user._id);
      const [students, tutors] = await Promise.all([
        Student.find({ userId: { $in: userIds } }).distinct("_id"),
        Tutor.find({ userId: { $in: userIds } }).distinct("_id"),
      ]);
      const requirementFilters = [];
      if (subjects.length) {
        requirementFilters.push({ subjectId: { $in: subjects.map(item => item._id) } });
      }
      if (topics.length) {
        requirementFilters.push({ topicId: { $in: topics.map(item => item._id) } });
      }
      const requirementIds = [
        ...customRequirements,
        ...(requirementFilters.length
          ? await LearningRequirement.find({ $or: requirementFilters }).distinct("_id")
          : []),
      ];
      const appointmentFilters = [];
      if (students.length) appointmentFilters.push({ studentId: { $in: students } });
      if (tutors.length) appointmentFilters.push({ tutorId: { $in: tutors } });
      if (requirementIds.length) {
        appointmentFilters.push({ requirementId: { $in: requirementIds } });
      }
      const appointmentIds = appointmentFilters.length
        ? await Appointment.find({ $or: appointmentFilters }).distinct("_id")
        : [];
      const searchFilters = [];
      if (mongoose.isValidObjectId(queryText)) {
        searchFilters.push(
          { _id: queryText },
          { appointmentId: queryText }
        );
      }
      if (students.length) searchFilters.push({ studentId: { $in: students } });
      if (tutors.length) searchFilters.push({ tutorId: { $in: tutors } });
      if (appointmentIds.length) {
        searchFilters.push({ appointmentId: { $in: appointmentIds } });
      }
      conditions.push(searchFilters.length ? { $or: searchFilters } : { _id: null });
    }
  }

  const filter = conditions.length ? { $and: conditions } : {};
  const [records, total, live, completed, scheduled, cancelled] = await Promise.all([
    Session.find(filter)
      .populate(sessionPopulations)
      .sort({ actualStart: -1, scheduledStart: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Session.countDocuments(filter),
    Session.countDocuments({ status: "IN_PROGRESS" }),
    Session.countDocuments({ status: "COMPLETED" }),
    Session.countDocuments({ status: "SCHEDULED" }),
    Session.countDocuments({ status: "CANCELLED" }),
  ]);
  res.json({
    sessions: records,
    stats: { live, completed, scheduled, cancelled },
    page,
    limit,
    total,
  });
});

router.get("/sessions/:id", async (req, res) => {
  const session = await Session.findById(idParam(req.params.id))
    .populate(sessionPopulations)
    .populate({ path: "startedBy", select: "name" })
    .populate({ path: "endedBy", select: "name" })
    .populate({ path: "activity.actorId", select: "name" })
    .lean();
  if (!session) throw new HttpError(404, "Session not found.");
  res.json({ session });
});

router.get("/tutors", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const filter = {};
  if (req.query.status) {
    if (!["DRAFT", "SUBMITTED", "INTERVIEW_SCHEDULED", "INTERVIEW_COMPLETED", "APPROVED", "REJECTED", "REMOVED"].includes(req.query.status)) {
      throw new HttpError(400, "Invalid tutor application status.");
    }
    filter.applicationStatus = req.query.status;
  }
  const [tutors, total] = await Promise.all([
    Tutor.find(filter)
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
      .populate("userId", "name email")
      .populate("expertise.subjectId", "name")
      .populate("expertise.topicIds", "name")
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: -1 })
      .lean(),
    Tutor.countDocuments(filter),
  ]);
  res.json({
    tutors: tutors.map(tutor => ({
      ...tutor,
      applicationStatus: applicationStatusOf(tutor),
      qualifications: tutor.qualifications.map(publicQualification),
      identityDocument: publicIdentityDocument(tutor.identityDocument),
    })),
    page,
    limit,
    total,
  });
});

router.get("/tutors/pending", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const filter = {
    $or: [
      { applicationStatus: { $in: ["SUBMITTED", "INTERVIEW_SCHEDULED", "INTERVIEW_COMPLETED"] } },
      { applicationStatus: { $exists: false }, verificationStatus: "PENDING" },
    ],
  };
  const [tutors, total] = await Promise.all([
    Tutor.find(filter)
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
      .populate("userId", "name email")
      .skip(skip)
      .limit(limit)
      .sort({ createdAt: 1 })
      .lean(),
    Tutor.countDocuments(filter),
  ]);
  res.json({
    tutors: tutors.map(tutor => ({
      ...tutor,
      applicationStatus: applicationStatusOf(tutor),
      qualifications: tutor.qualifications.map(publicQualification),
      identityDocument: publicIdentityDocument(tutor.identityDocument),
    })),
    page,
    limit,
    total,
  });
});

router.get("/tutors/:id", async (req, res) => {
  const tutorId = idParam(req.params.id);
  const { page, limit, skip } = pageOptions(req.query);
  const [tutor, reviews, totalReviews] = await Promise.all([
    Tutor.findById(tutorId)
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
      .populate("userId", "name email phone emailVerified accountStatus")
      .populate("expertise.subjectId", "name")
      .populate("expertise.topicIds", "name")
      .lean(),
    Review.find({ tutorId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate({
        path: "studentId",
        select: "userId",
        populate: { path: "userId", select: "name" },
      })
      .lean(),
    Review.countDocuments({ tutorId }),
  ]);
  if (!tutor) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  res.json({
    tutor: {
      ...tutor,
      applicationStatus: applicationStatusOf(tutor),
      qualifications: tutor.qualifications.map(publicQualification),
      identityDocument: publicIdentityDocument(tutor.identityDocument),
    },
    reviews,
    page,
    limit,
    totalReviews,
  });
});

router.patch("/tutors/:id/interview", async (req, res) => {
  const { scheduledAt, meetingUrl } = req.body || {};
  const interviewDate = parseISODateTime(scheduledAt, "scheduledAt");
  if (interviewDate <= new Date()) {
    throw new HttpError(400, "The interview must be scheduled in the future.");
  }
  if (typeof meetingUrl !== "string" || meetingUrl.length > 800) {
    throw new HttpError(400, "A valid online interview URL is required.");
  }
  let parsedMeetingUrl;
  try {
    parsedMeetingUrl = new URL(meetingUrl);
  } catch {
    throw new HttpError(400, "A valid online interview URL is required.");
  }
  if (parsedMeetingUrl.protocol !== "https:") {
    throw new HttpError(400, "The interview URL must use HTTPS.");
  }

  const tutor = await Tutor.findById(idParam(req.params.id));
  if (!tutor) {
    throw new HttpError(404, "Tutor application not found.");
  }
  if (!["SUBMITTED", "INTERVIEW_SCHEDULED"].includes(tutor.applicationStatus)) {
    throw new HttpError(409, "This application is not eligible for interview scheduling.");
  }
  tutor.applicationStatus = "INTERVIEW_SCHEDULED";
  tutor.interview = {
    scheduledAt: interviewDate,
    meetingUrl: parsedMeetingUrl.toString(),
    scheduledBy: req.user.id,
  };
  await tutor.save();
  await notify({
    userId: tutor.userId,
    type: "TUTOR_VERIFICATION",
    title: "Online tutor interview scheduled",
    message: `Your online tutor interview is scheduled for ${interviewDate.toISOString()}. Join: ${parsedMeetingUrl.toString()}`,
    relatedEntityType: "TUTOR",
    relatedEntityId: tutor._id,
  });
  res.json({
    applicationStatus: tutor.applicationStatus,
    interview: {
      scheduledAt: tutor.interview.scheduledAt,
      meetingUrl: tutor.interview.meetingUrl,
    },
  });
});

router.patch("/tutors/:id/interview/complete", async (req, res) => {
  const tutor = await Tutor.findById(idParam(req.params.id));
  if (!tutor) {
    throw new HttpError(404, "Tutor application not found.");
  }
  if (
    tutor.applicationStatus !== "INTERVIEW_SCHEDULED" ||
    !tutor.interview?.scheduledAt ||
    tutor.interview.scheduledAt > new Date()
  ) {
    throw new HttpError(409, "The scheduled interview must take place before it can be marked complete.");
  }
  tutor.applicationStatus = "INTERVIEW_COMPLETED";
  await tutor.save();
  await notify({
    userId: tutor.userId,
    type: "TUTOR_VERIFICATION",
    title: "Tutor interview completed",
    message: "Your tutor interview is complete. The admin team will send you a final application decision.",
    relatedEntityType: "TUTOR",
    relatedEntityId: tutor._id,
  });
  res.json({ applicationStatus: tutor.applicationStatus });
});

router.get(
  "/tutors/:tutorId/identity-document",
  async (req, res) => {
    const tutor = await Tutor.findById(idParam(req.params.tutorId))
      .select("+identityDocument.reference +identityDocument.name");
    if (!tutor) {
      throw new HttpError(404, "Tutor profile not found.");
    }
    if (!tutor.identityDocument?.reference) {
      throw new HttpError(404, "Identity document not found.");
    }
    const { client, bucketName } = await getPrivateDocumentsBucket();
    const { data, error } = await client.storage
      .from(bucketName)
      .createSignedUrl(tutor.identityDocument.reference, 60, {
        download: tutor.identityDocument.name,
      });
    if (error) {
      console.error("Unable to create tutor identity document link.");
      throw new HttpError(502, "Unable to open the identity document.");
    }
    res.json({ url: data.signedUrl });
  }
);

router.get(
  "/tutors/:tutorId/qualifications/:qualificationId/document",
  async (req, res) => {
    const tutor = await Tutor.findById(idParam(req.params.tutorId))
      .select("+qualifications.documentReference +qualifications.documentName");
    if (!tutor) {
      throw new HttpError(404, "Tutor profile not found.");
    }
    const qualification = tutor.qualifications.id(
      idParam(req.params.qualificationId)
    );
    if (!qualification?.documentReference) {
      throw new HttpError(404, "Qualification document not found.");
    }
    const { client, bucketName } = await getPrivateDocumentsBucket();
    const { data, error } = await client.storage
      .from(bucketName)
      .createSignedUrl(qualification.documentReference, 60, {
        download: qualification.documentName,
      });
    if (error) {
      console.error("Unable to create tutor qualification document link.");
      throw new HttpError(502, "Unable to open the qualification document.");
    }
    res.json({ url: data.signedUrl });
  }
);

router.patch("/tutors/:id/verification", async (req, res) => {
  const { status, rejectionReason } = req.body || {};
  if (!["APPROVED", "REJECTED"].includes(status)) {
    throw new HttpError(400, "status must be APPROVED or REJECTED.");
  }
  if (
    status === "REJECTED" &&
    (typeof rejectionReason !== "string" || !rejectionReason.trim())
  ) {
    throw new HttpError(400, "rejectionReason is required when rejecting a tutor.");
  }
  const tutor = await Tutor.findById(idParam(req.params.id));
  if (!tutor) {
    throw new HttpError(404, "Tutor application not found.");
  }
  if (["APPROVED", "REJECTED"].includes(tutor.applicationStatus)) {
    throw new HttpError(409, "This application has already received a final decision.");
  }
  if (tutor.applicationStatus !== "INTERVIEW_COMPLETED") {
    throw new HttpError(409, "Complete the scheduled interview before making a final decision.");
  }
  tutor.applicationStatus = status;
  tutor.verificationStatus = status;
  tutor.profileStatus = status === "APPROVED" ? "ACTIVE" : "DRAFT";
  tutor.acceptingRequests = false;
  tutor.reviewedBy = req.user.id;
  tutor.reviewedAt = new Date();
  tutor.rejectionReason = status === "REJECTED"
    ? rejectionReason.trim().slice(0, 1000)
    : undefined;
  await tutor.save();
  await notify({
    userId: tutor.userId,
    type: "TUTOR_VERIFICATION",
    title: status === "APPROVED" ? "Tutor profile approved" : "Tutor profile update",
    message: status === "APPROVED"
      ? "Your tutor profile was approved."
      : "Your tutor application was not approved.",
    relatedEntityType: "TUTOR",
    relatedEntityId: tutor._id,
  });
  res.json({
    tutor: {
      id: tutor._id,
      applicationStatus: tutor.applicationStatus,
      verificationStatus: tutor.verificationStatus,
      profileStatus: tutor.profileStatus,
      reviewedAt: tutor.reviewedAt,
      rejectionReason: tutor.rejectionReason,
    },
  });
});

router.patch("/tutors/:id/profile-status", async (req, res) => {
  const { profileStatus } = req.body || {};
  if (!["DRAFT", "ACTIVE", "INACTIVE"].includes(profileStatus)) {
    throw new HttpError(400, "Invalid profileStatus.");
  }
  const tutor = await Tutor.findById(idParam(req.params.id));
  if (!tutor) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  if (profileStatus === "ACTIVE" && tutor.verificationStatus !== "APPROVED") {
    throw new HttpError(409, "Only approved tutors may be activated.");
  }
  tutor.profileStatus = profileStatus;
  await tutor.save();
  res.json({ tutor });
});

router.patch("/tutors/:id/removal", async (req, res) => {
  const reason = req.body?.reason;
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 1000) {
    throw new HttpError(400, "A removal reason between 1 and 1000 characters is required.");
  }

  const tutor = await Tutor.findById(idParam(req.params.id));
  if (!tutor) {
    throw new HttpError(404, "Tutor profile not found.");
  }
  if (
    tutor.applicationStatus !== "APPROVED" ||
    tutor.verificationStatus !== "APPROVED" ||
    tutor.profileStatus !== "ACTIVE"
  ) {
    throw new HttpError(409, "Only an active approved tutor can be removed.");
  }

  tutor.applicationStatus = "REMOVED";
  tutor.profileStatus = "INACTIVE";
  tutor.acceptingRequests = false;
  tutor.removalReason = reason.trim();
  tutor.reviewedBy = req.user.id;
  tutor.reviewedAt = new Date();
  await tutor.save();
  await notify({
    userId: tutor.userId,
    type: "TUTOR_VERIFICATION",
    title: "Tutor access has been removed",
    message: `Your TutorRush tutor access has been removed. Reason: ${tutor.removalReason}`,
    relatedEntityType: "TUTOR",
    relatedEntityId: tutor._id,
  });

  res.json({
    tutor: {
      id: tutor._id,
      applicationStatus: tutor.applicationStatus,
      profileStatus: tutor.profileStatus,
      acceptingRequests: tutor.acceptingRequests,
      removalReason: tutor.removalReason,
      reviewedAt: tutor.reviewedAt,
    },
  });
});

router.patch("/users/:id/account-status", async (req, res) => {
  const { accountStatus } = req.body || {};
  if (!["ACTIVE", "SUSPENDED", "DEACTIVATED"].includes(accountStatus)) {
    throw new HttpError(400, "Invalid accountStatus.");
  }
  const user = await User.findByIdAndUpdate(
    idParam(req.params.id),
    { $set: { accountStatus } },
    { new: true, runValidators: true }
  );
  if (!user) {
    throw new HttpError(404, "User not found.");
  }
  res.json({
    user: {
      id: user._id,
      accountStatus: user.accountStatus,
    },
  });
});

router.get("/withdrawals", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const allowedStatuses = ["REQUESTED", "APPROVED", "REJECTED", "PAID"];
  if (req.query.status && !allowedStatuses.includes(req.query.status)) {
    throw new HttpError(400, "Invalid withdrawal status.");
  }
  const filter = req.query.status
    ? { status: req.query.status }
    : { status: { $in: ["REQUESTED", "APPROVED"] } };
  const [records, total] = await Promise.all([
    WithdrawalRequest.find(filter)
      .select("+payoutDetailsCiphertext +payoutDetailsIv +payoutDetailsAuthTag")
      .populate({
        path: "tutorId",
        select: "userId",
        populate: { path: "userId", select: "name" },
      })
      .sort({ createdAt: 1 })
      .skip(skip)
      .limit(limit),
    WithdrawalRequest.countDocuments(filter),
  ]);
  res.json({
    withdrawals: records.map(record => ({
      id: record._id,
      tutor: {
        id: record.tutorId?._id,
        name: record.tutorId?.userId?.name || "Tutor",
      },
      amountPaise: record.amountPaise,
      payoutMethod: record.payoutMethod,
      destinationLabel: record.destinationLabel,
      payoutDetails: decryptPayoutDetails(record),
      status: record.status,
      adminNote: record.adminNote,
      payoutReference: record.payoutReference,
      createdAt: record.createdAt,
      reviewedAt: record.reviewedAt,
      paidAt: record.paidAt,
    })),
    page,
    limit,
    total,
  });
});

router.post("/withdrawals/:id/review", async (req, res) => {
  const { status, adminNote, payoutReference } = req.body || {};
  if (!["APPROVED", "REJECTED", "PAID"].includes(status)) {
    throw new HttpError(400, "status must be APPROVED, REJECTED, or PAID.");
  }
  if (adminNote !== undefined && (
    typeof adminNote !== "string" ||
    adminNote.trim().length > 1000
  )) {
    throw new HttpError(400, "adminNote must be 1,000 characters or fewer.");
  }
  if (status === "REJECTED" && !adminNote?.trim()) {
    throw new HttpError(400, "A reason is required when rejecting a withdrawal.");
  }
  const normalizedReference = typeof payoutReference === "string"
    ? payoutReference.trim()
    : "";
  if (
    status === "PAID" &&
    (normalizedReference.length < 3 || normalizedReference.length > 100)
  ) {
    throw new HttpError(400, "A transfer reference between 3 and 100 characters is required to mark a withdrawal paid.");
  }

  const dbSession = await mongoose.startSession();
  let withdrawal;
  try {
    await dbSession.withTransaction(async () => {
      withdrawal = await WithdrawalRequest.findById(
        idParam(req.params.id)
      ).session(dbSession);
      if (!withdrawal) {
        throw new HttpError(404, "Withdrawal request not found.");
      }
      const allowedTransition =
        (withdrawal.status === "REQUESTED" &&
          ["APPROVED", "REJECTED"].includes(status)) ||
        (withdrawal.status === "APPROVED" &&
          ["REJECTED", "PAID"].includes(status));
      if (!allowedTransition) {
        throw new HttpError(409, "This withdrawal request cannot be changed to that status.");
      }
      withdrawal.status = status;
      withdrawal.reviewedBy = req.user.id;
      withdrawal.reviewedAt = new Date();
      if (adminNote !== undefined) withdrawal.adminNote = adminNote.trim();
      if (status === "PAID") {
        withdrawal.payoutReference = normalizedReference;
        withdrawal.paidAt = new Date();
      }
      await withdrawal.save({ session: dbSession });
      const tutor = await Tutor.findById(withdrawal.tutorId).session(dbSession);
      if (!tutor) {
        throw new HttpError(409, "Withdrawal tutor profile is unavailable.");
      }
      await notify({
        userId: tutor.userId,
        type: "PAYMENT_EVENT",
        title: `Withdrawal ${status.toLowerCase()}`,
        message: status === "PAID"
          ? "Your withdrawal was marked paid by the administrator."
          : status === "REJECTED"
            ? `Your withdrawal was rejected: ${withdrawal.adminNote}`
            : "Your withdrawal was approved and is awaiting transfer.",
        relatedEntityType: "PAYMENT",
        relatedEntityId: withdrawal._id,
        session: dbSession,
      });
    });
  } finally {
    await dbSession.endSession();
  }
  res.json({
    withdrawal: {
      id: withdrawal._id,
      status: withdrawal.status,
      adminNote: withdrawal.adminNote,
      payoutReference: withdrawal.payoutReference,
      reviewedAt: withdrawal.reviewedAt,
      paidAt: withdrawal.paidAt,
    },
  });
});

router.get("/payments/refunds/pending", async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const filter = { status: "REFUND_PENDING" };
  const [records, total] = await Promise.all([
    Payment.find(filter)
      .sort({ updatedAt: 1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Payment.countDocuments(filter),
  ]);
  const payments = records.map(record => ({
    id: record._id,
    appointmentId: record.appointmentId,
    payerId: record.payerId,
    amountPaise: record.amountPaise,
    refundAmountPaise: record.refundAmountPaise,
    refundId: record.refundId,
    refundRequestStartedAt: record.refundRequestStartedAt,
    createdAt: record.createdAt,
  }));
  res.json({ payments, page, limit, total });
});

router.post("/payments/:id/refund", async (req, res) => {
  const payment = await Payment.findOne({
    _id: idParam(req.params.id),
    status: "REFUND_PENDING",
  });
  if (!payment) {
    throw new HttpError(404, "Pending refund not found.");
  }
  if (payment.refundId) {
    return res.json({
      paymentId: payment._id,
      refundId: payment.refundId,
      refundAmountPaise: payment.refundAmountPaise,
      status: payment.status,
    });
  }
  const amountPaise = req.body?.amountPaise;
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 1) {
    throw new HttpError(400, "amountPaise must be a positive integer.");
  }
  const refund = await startRefund(payment, amountPaise);
  res.status(202).json({
    paymentId: payment._id,
    refundId: refund.id,
    refundAmountPaise: amountPaise,
    status: payment.status,
  });
});

export default router;
