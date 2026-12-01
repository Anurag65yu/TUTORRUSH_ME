import { requireAuth } from "../middleware/auth.js";
import { createSession, hashToken, randomToken } from "../utils/auth.js";
import {
  accountLink,
  sendAccountLink,
  sendPasswordChangedEmail,
  sendVerificationEmail,
} from "../utils/mail.js";
import { HttpError, publicUser } from "../utils/http.js";
import { verifyGoogleIdToken } from "../utils/googleAuth.js";
import bcrypt from "bcryptjs";
import express from "express";
import AuthSession from "../models/AuthSession.js";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import LearningRequirement from "../models/LearningRequirement.js";
import Notification from "../models/Notification.js";
import Payment from "../models/Payment.js";
import Review from "../models/Review.js";
import Session from "../models/Session.js";
import Student from "../models/Student.js";
import Tutor from "../models/Tutor.js";
import User from "../models/User.js";
import { getPrivateDocumentsBucket, getProfileAvatarBucket } from "../utils/supabaseStorage.js";
import multer from "multer";
import { randomBytes, randomUUID } from "node:crypto";

const router = express.Router();
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const avatarTypes = new Map([["image/jpeg", "jpg"], ["image/png", "png"], ["image/webp", "webp"]]);
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    if (!avatarTypes.has(file.mimetype)) return callback(new HttpError(400, "Choose a JPG, PNG, or WebP profile photo."));
    callback(null, true);
  },
});
function receiveAvatar(req, res, next) {
  avatarUpload.single("avatar")(req, res, error => {
    if (!error) return next();
    if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
      return next(new HttpError(413, "Profile photos must be 2 MB or smaller."));
    }
    return next(error);
  });
}
function validAvatarSignature(file) {
  if (file.mimetype === "image/png") return file.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (file.mimetype === "image/jpeg") return file.buffer.length >= 3 && file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff;
  return file.buffer.length >= 12 && file.buffer.subarray(0, 4).toString("ascii") === "RIFF" && file.buffer.subarray(8, 12).toString("ascii") === "WEBP";
}

function validatePassword(password) {
  if (
    typeof password !== "string" ||
    password.length < 12 ||
    Buffer.byteLength(password, "utf8") > 72
  ) {
    throw new HttpError(
      400,
      "Password must be at least 12 characters and no more than 72 UTF-8 bytes."
    );
  }
}

function validRole(role) {
  return role === "STUDENT" || role === "TUTOR";
}

async function sendPasswordChangeNotice(user) {
  try {
    await sendPasswordChangedEmail({ to: user.email, name: user.name });
    return true;
  } catch (error) {
    console.error("Password changed, but the security email could not be sent:", error.message);
    return false;
  }
}

router.post("/register", async (req, res) => {
  const { name, email, password, role } = req.body || {};
  validatePassword(password);
  if (!validRole(role)) {
    throw new HttpError(400, "role must be STUDENT or TUTOR.");
  }

  const verificationToken = randomToken();
  const user = await User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 12),
    role,
    roles: [role],
    emailVerificationTokenHash: hashToken(verificationToken),
    emailVerificationExpiresAt: new Date(Date.now() + EMAIL_VERIFY_TTL_MS),
  });

  try {
    await sendVerificationEmail({
      to: user.email,
      name: user.name,
      url: accountLink("/verify-email", verificationToken),
      expiry: "24 hours",
    });
  } catch (error) {
    await User.deleteOne({ _id: user._id });
    throw error;
  }

  res.status(201).json({
    message: "Account created. Check your email to verify your address.",
  });
});

router.post("/verify-email", async (req, res) => {
  const { token } = req.body || {};
  if (typeof token !== "string" || token.length < 32) {
    throw new HttpError(400, "A valid verification token is required.");
  }
  const user = await User.findOne({
    emailVerificationTokenHash: hashToken(token),
    emailVerificationExpiresAt: { $gt: new Date() },
  }).select("+emailVerificationTokenHash +emailVerificationExpiresAt");
  if (!user) {
    throw new HttpError(400, "Verification link is invalid or expired.");
  }

  user.emailVerified = true;
  user.emailVerificationTokenHash = undefined;
  user.emailVerificationExpiresAt = undefined;
  await user.save();
  res.json({ message: "Email address verified." });
});

router.post("/resend-verification", async (req, res) => {
  const email = req.body?.email;
  if (typeof email !== "string" || !email.trim()) {
    throw new HttpError(400, "A valid email is required.");
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() });
  if (user && !user.emailVerified && user.accountStatus === "ACTIVE") {
    const token = randomToken();
    user.emailVerificationTokenHash = hashToken(token);
    user.emailVerificationExpiresAt = new Date(Date.now() + EMAIL_VERIFY_TTL_MS);
    await user.save();
    await sendVerificationEmail({
      to: user.email,
      name: user.name,
      url: accountLink("/verify-email", token),
      expiry: "24 hours",
    });
  }

  res.json({
    message: "If the account needs verification, a new link has been sent.",
  });
});

router.post("/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string") {
    throw new HttpError(400, "Email and password are required.");
  }
  const user = await User.findOne({ email: email.trim().toLowerCase() })
    .select("+passwordHash");
  if (!user?.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, "Email or password is incorrect.");
  }
  if (user.accountStatus !== "ACTIVE") {
    throw new HttpError(403, "This account cannot access the service.");
  }

  user.lastLoginAt = new Date();
  await user.save();
  res.json({
    user: publicUser(user),
    ...await createSession(user, req.get("user-agent")),
  });
});

router.post("/google", async (req, res) => {
  const { credential, mode = "login", role } = req.body || {};
  if (!["login", "register"].includes(mode)) {
    throw new HttpError(400, "mode must be login or register.");
  }
  if (mode === "register" && !validRole(role)) {
    throw new HttpError(400, "role must be STUDENT or TUTOR.");
  }

  const google = await verifyGoogleIdToken(credential);
  let user = await User.findOne({ googleSub: google.sub }).select("+googleSub");

  if (!user) {
    user = await User.findOne({ email: google.email }).select("+googleSub");
    if (user) {
      if (user.googleSub && user.googleSub !== google.sub) {
        throw new HttpError(409, "This email is linked to another Google account.");
      }
      user.googleSub = google.sub;
      user.emailVerified = true;
      user.emailVerificationTokenHash = undefined;
      user.emailVerificationExpiresAt = undefined;
    } else {
      if (mode === "login") {
        throw new HttpError(404, "No TutorRush account was found. Create an account first.");
      }
      user = await User.create({
        name: google.name || google.email.split("@")[0],
        email: google.email,
        googleSub: google.sub,
        googlePicture: google.picture || undefined,
        role,
        roles: [role],
        emailVerified: true,
      });
    }
  }

  if (user.accountStatus !== "ACTIVE") {
    throw new HttpError(403, "This account cannot access the service.");
  }

  if (google.picture && !user.avatarUrl) user.googlePicture = google.picture;
  user.lastLoginAt = new Date();
  await user.save();
  res.json({
    user: publicUser(user),
    ...await createSession(user, req.get("user-agent")),
  });
});

router.post("/avatar", requireAuth, receiveAvatar, async (req, res) => {
  if (!req.file) throw new HttpError(400, "Choose a profile photo to upload.");
  if (!validAvatarSignature(req.file)) throw new HttpError(400, "The selected file does not match its image type.");
  const user = await User.findById(req.user.id).select("+avatarStoragePath");
  if (!user) throw new HttpError(401, "Your account could not be verified.");
  const { client, bucketName } = await getProfileAvatarBucket();
  const previousPath = user.avatarStoragePath;
  const storagePath = `${user._id}/${randomUUID()}.${avatarTypes.get(req.file.mimetype)}`;
  const { error: uploadError } = await client.storage.from(bucketName).upload(storagePath, req.file.buffer, {
    contentType: req.file.mimetype,
    cacheControl: "3600",
    upsert: false,
  });
  if (uploadError) {
    console.error("Profile photo upload failed.");
    throw new HttpError(502, "Unable to save your profile photo. Please try again.");
  }
  user.avatarStoragePath = storagePath;
  user.avatarUrl = client.storage.from(bucketName).getPublicUrl(storagePath).data.publicUrl;
  try {
    await user.save();
  } catch (error) {
    await client.storage.from(bucketName).remove([storagePath]);
    throw error;
  }
  if (previousPath) {
    const { error } = await client.storage.from(bucketName).remove([previousPath]);
    if (error) console.error("Unable to remove replaced profile photo.");
  }
  res.status(201).json({ user: publicUser(user) });
});

router.delete("/avatar", requireAuth, async (req, res) => {
  const user = await User.findById(req.user.id).select("+avatarStoragePath");
  if (!user) throw new HttpError(401, "Your account could not be verified.");
  const previousPath = user.avatarStoragePath;
  user.avatarStoragePath = undefined;
  user.avatarUrl = undefined;
  await user.save();
  if (previousPath) {
    try {
      const { client, bucketName } = await getProfileAvatarBucket();
      const { error } = await client.storage.from(bucketName).remove([previousPath]);
      if (error) console.error("Unable to remove profile photo from storage.");
    } catch {
      console.error("Unable to remove profile photo from storage.");
    }
  }
  res.json({ user: publicUser(user) });
});

router.post("/refresh", async (req, res) => {
  const { refreshToken } = req.body || {};
  if (typeof refreshToken !== "string" || refreshToken.length < 32) {
    throw new HttpError(400, "A valid refresh token is required.");
  }

  const session = await AuthSession.findOne({
    refreshTokenHash: hashToken(refreshToken),
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  }).select("+refreshTokenHash");
  if (!session) {
    throw new HttpError(401, "Refresh token is invalid or expired.");
  }

  const revoked = await AuthSession.updateOne(
    { _id: session._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  if (revoked.modifiedCount !== 1) {
    throw new HttpError(401, "Refresh token has already been used.");
  }

  const user = await User.findById(session.userId);
  if (!user || user.accountStatus !== "ACTIVE") {
    throw new HttpError(401, "This account cannot access the service.");
  }
  res.json(await createSession(user, req.get("user-agent")));
});

router.post("/logout", async (req, res) => {
  const { refreshToken } = req.body || {};
  if (typeof refreshToken !== "string") {
    throw new HttpError(400, "refreshToken is required.");
  }
  await AuthSession.updateOne(
    {
      refreshTokenHash: hashToken(refreshToken),
      revokedAt: null,
    },
    { $set: { revokedAt: new Date() } }
  );
  res.json({ message: "Session signed out." });
});

router.post("/forgot-password", async (req, res) => {
  const email = req.body?.email;
  if (typeof email !== "string") {
    throw new HttpError(400, "A valid email is required.");
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() });
  if (user && user.accountStatus === "ACTIVE") {
    const token = randomToken();
    user.passwordResetTokenHash = hashToken(token);
    user.passwordResetExpiresAt = new Date(Date.now() + PASSWORD_RESET_TTL_MS);
    await user.save();
    await sendAccountLink({
      to: user.email,
      subject: "Reset your TutorRush password",
      heading: "Reset your TutorRush password.",
      url: accountLink("/reset-password", token),
      expiry: "1 hour",
    });
  }

  res.json({
    message: "If the account exists, password reset instructions have been sent.",
  });
});

router.post("/reset-password", async (req, res) => {
  const { token, password } = req.body || {};
  if (typeof token !== "string" || token.length < 32) {
    throw new HttpError(400, "A valid reset token is required.");
  }
  validatePassword(password);
  const user = await User.findOne({
    passwordResetTokenHash: hashToken(token),
    passwordResetExpiresAt: { $gt: new Date() },
  }).select("+passwordResetTokenHash +passwordResetExpiresAt");
  if (!user) {
    throw new HttpError(400, "Password reset link is invalid or expired.");
  }

  user.passwordHash = await bcrypt.hash(password, 12);
  user.passwordResetTokenHash = undefined;
  user.passwordResetExpiresAt = undefined;
  await user.save();
  await AuthSession.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  const securityNoticeSent = await sendPasswordChangeNotice(user);
  res.json({
    message: "Password has been reset. Sign in again.",
    securityNoticeSent,
  });
});

router.post("/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  validatePassword(newPassword);
  const user = await User.findById(req.user.id).select("+passwordHash");
  if (
    typeof currentPassword !== "string" ||
    !user ||
    !(await bcrypt.compare(currentPassword, user.passwordHash))
  ) {
    throw new HttpError(401, "Current password is incorrect.");
  }

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();
  await AuthSession.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  const securityNoticeSent = await sendPasswordChangeNotice(user);
  res.json({
    message: "Password changed. Sign in again.",
    securityNoticeSent,
  });
});

router.get("/me", requireAuth, async (req, res) => {
  const user = await User.findById(req.user.id);
  res.json({ user: publicUser(user) });
});

router.patch("/me", requireAuth, async (req, res) => {
  const allowed = ["name", "phone"];
  const update = Object.fromEntries(
    allowed.filter(key => Object.hasOwn(req.body || {}, key))
      .map(key => [key, req.body[key]])
  );
  if (!Object.keys(update).length) {
    throw new HttpError(400, "Provide a name or phone number to update.");
  }
  const lockedTutorApplication = await Tutor.exists({
    userId: req.user.id,
    applicationStatus: {
      $in: ["SUBMITTED", "INTERVIEW_SCHEDULED", "INTERVIEW_COMPLETED", "REJECTED", "REMOVED"],
    },
  });
  if (lockedTutorApplication) {
    throw new HttpError(409, "Account details are locked while your application is under review or tutor access is closed.");
  }
  const user = await User.findByIdAndUpdate(
    req.user.id,
    { $set: update },
    { new: true, runValidators: true }
  );
  res.json({ user: publicUser(user) });
});

router.delete("/account", requireAuth, async (req, res) => {
  const password = req.body?.password;
  const googleCredential = req.body?.googleCredential;
  const hasPassword = typeof password === "string" && password.length > 0;
  const hasGoogleCredential =
    typeof googleCredential === "string" && googleCredential.length > 0;

  if (hasPassword === hasGoogleCredential) {
    throw new HttpError(
      400,
      "Confirm account deletion with either your password or Google."
    );
  }

  const user = await User.findById(req.user.id)
    .select("+passwordHash +googleSub +avatarStoragePath");
  if (!user) {
    throw new HttpError(401, "Your account could not be verified.");
  }

  if (hasPassword) {
    if (!user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
      throw new HttpError(401, "Current password is incorrect.");
    }
  } else {
    const google = await verifyGoogleIdToken(googleCredential);
    const recentlyIssued = Number.isFinite(google.iat) &&
      Math.floor(Date.now() / 1000) - google.iat <= 5 * 60;
    const identityMatches = user.googleSub
      ? user.googleSub === google.sub
      : user.emailVerified && user.email === google.email;

    if (!recentlyIssued || !identityMatches) {
      throw new HttpError(
        401,
        "Please confirm with the Google account linked to your TutorRush account."
      );
    }
  }

  const [student, tutor] = await Promise.all([
    Student.findOne({ userId: user._id }).select("_id"),
    Tutor.findOne({ userId: user._id })
      .select("+identityDocument.reference +qualifications.documentReference"),
  ]);
  const participantFilters = [
    ...(student ? [{ studentId: student._id }] : []),
    ...(tutor ? [{ tutorId: tutor._id }] : []),
  ];
  const activeAppointmentStates = [
    "PENDING",
    "ACCEPTED",
    "CONFIRMED",
    "IN_PROGRESS",
    "SESSION_COMPLETED",
  ];
  if (participantFilters.length) {
    const activeAppointment = await Appointment.exists({
      $or: participantFilters.map(filter => ({
        ...filter,
        status: { $in: activeAppointmentStates },
      })),
    });
    const pendingRefund = await Appointment.exists({
      $or: participantFilters.map(filter => ({
        ...filter,
        paymentStatus: "REFUND_PENDING",
      })),
    });
    if (activeAppointment || pendingRefund) {
      throw new HttpError(
        409,
        "Resolve active appointments and pending refunds before deleting your account."
      );
    }
  }
  if (await Payment.exists({
    payerId: user._id,
    status: { $in: ["CREATED", "PENDING", "REFUND_PENDING"] },
  })) {
    throw new HttpError(
      409,
      "Resolve pending payments or refunds before deleting your account."
    );
  }

  const avatarPath = user.avatarStoragePath;
  const documentPaths = (tutor?.qualifications || [])
    .map(qualification => qualification.documentReference)
    .filter(Boolean);
  if (tutor?.identityDocument?.reference) {
    documentPaths.push(tutor.identityDocument.reference);
  }
  const session = await mongoose.startSession();
  const replacementPasswordHash = await bcrypt.hash(
    randomBytes(48).toString("base64url"),
    12
  );

  try {
    await session.withTransaction(async () => {
      if (participantFilters.length) {
        const unresolvedAppointment = await Appointment.exists({
          $or: participantFilters.map(filter => ({
            ...filter,
            status: { $in: activeAppointmentStates },
          })),
        }).session(session);
        const unresolvedRefund = await Appointment.exists({
          $or: participantFilters.map(filter => ({
            ...filter,
            paymentStatus: "REFUND_PENDING",
          })),
        }).session(session);
        const unresolvedPayment = await Payment.exists({
          payerId: user._id,
          status: { $in: ["CREATED", "PENDING", "REFUND_PENDING"] },
        }).session(session);
        if (unresolvedAppointment || unresolvedRefund || unresolvedPayment) {
          throw new HttpError(
            409,
            "Resolve active appointments and pending refunds before deleting your account."
          );
        }
      }

      const appointments = participantFilters.length
        ? await Appointment.find({ $or: participantFilters })
          .select("studentId tutorId requirementId")
          .session(session)
          .lean()
        : [];
      const requirementIds = [...new Set(
        appointments.map(appointment => String(appointment.requirementId))
      )];
      const studentHasHistory = Boolean(student) && (
        appointments.some(appointment => String(appointment.studentId) === String(student._id)) ||
        await Review.exists({ studentId: student._id }).session(session)
      );
      const tutorHasHistory = Boolean(tutor) && (
        appointments.some(appointment => String(appointment.tutorId) === String(tutor._id)) ||
        await Review.exists({ tutorId: tutor._id }).session(session)
      );

      if (student) {
        await Review.updateMany(
          { studentId: student._id },
          { $set: { comment: "" } },
          { session }
        );
        if (studentHasHistory) {
          await Student.updateOne(
            { _id: student._id },
            {
              $set: {
                educationLevel: "OTHER",
                institution: "",
                subjects: [],
                learningPreferences: "",
                preferredTeachingModes: [],
              },
              $unset: { location: "" },
            },
            { session }
          );
          await LearningRequirement.deleteMany({
            studentId: student._id,
            _id: { $nin: requirementIds },
          }, { session });
          await LearningRequirement.updateMany(
            {
              studentId: student._id,
              _id: { $in: requirementIds },
              topicId: { $exists: true },
            },
            {
              $set: { description: "Details removed at the account owner's request." },
              $unset: {
                customTopic: "",
                location: "",
              },
            },
            { session }
          );
          await LearningRequirement.updateMany(
            {
              studentId: student._id,
              _id: { $in: requirementIds },
              topicId: { $exists: false },
            },
            {
              $set: {
                customTopic: "Details removed at the account owner's request.",
                description: "Details removed at the account owner's request.",
              },
              $unset: { location: "" },
            },
            { session }
          );
        } else {
          await LearningRequirement.deleteMany({ studentId: student._id }, { session });
          await Student.deleteOne({ _id: student._id }, { session });
        }
      }

      if (tutor) {
        if (tutorHasHistory) {
          await Tutor.updateOne(
            { _id: tutor._id },
            {
              $set: {
                bio: "",
                qualifications: [],
                qualificationVerification: [],
                expertise: [],
                experienceYears: 0,
                teachingModes: ["ONLINE"],
                pricing: { hourlyRatePaise: 1, currency: "INR" },
                profileStatus: "INACTIVE",
                acceptingRequests: false,
              },
              $unset: {
                availability: "",
                location: "",
                interview: "",
                rejectionReason: "",
              },
            },
            { session }
          );
        } else {
          await Tutor.deleteOne({ _id: tutor._id }, { session });
        }
      }

      if (participantFilters.length) {
        await Appointment.updateMany(
          { $or: participantFilters },
          {
            $unset: {
              "location.city": "",
              "location.state": "",
              "location.country": "",
              "location.address": "",
              cancellationReason: "",
            },
          },
          { session }
        );
        const appointmentIds = appointments.map(appointment => appointment._id);
        await Session.updateMany(
          { appointmentId: { $in: appointmentIds } },
          {
            $unset: {
              meetingProvider: "",
              meetingReference: "",
              joinAllowedFrom: "",
              joinAllowedUntil: "",
              "location.city": "",
              "location.state": "",
              "location.country": "",
              "location.address": "",
            },
          },
          { session }
        );
      }

      await AuthSession.deleteMany({ userId: user._id }, { session });
      await Notification.deleteMany({ userId: user._id }, { session });
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            name: "Deleted account",
            email: `deleted-${user._id}@deleted.tutorrush.invalid`,
            passwordHash: replacementPasswordHash,
            accountStatus: "DEACTIVATED",
            roles: [],
          },
          $unset: {
            phone: "",
            emailVerificationTokenHash: "",
            emailVerificationExpiresAt: "",
            passwordResetTokenHash: "",
            passwordResetExpiresAt: "",
            googleSub: "",
            avatarUrl: "",
            googlePicture: "",
            avatarStoragePath: "",
          },
        },
        { session }
      );
    });
  } finally {
    await session.endSession();
  }

  if (documentPaths.length) {
    try {
      const { client, bucketName } = await getPrivateDocumentsBucket();
      const { error } = await client.storage.from(bucketName).remove(documentPaths);
      if (error) {
        console.error("Unable to remove tutor documents after account deletion.");
        throw new HttpError(
          502,
          "Your account was deleted, but some tutor documents could not be removed. Contact support."
        );
      }
    } catch (error) {
      if (error instanceof HttpError && error.status === 502) throw error;
      console.error("Unable to remove tutor documents after account deletion.");
      throw new HttpError(
        502,
        "Your account was deleted, but some tutor documents could not be removed. Contact support."
      );
    }
  }

  if (avatarPath) {
    try {
      const { client, bucketName } = await getProfileAvatarBucket();
      const { error } = await client.storage.from(bucketName).remove([avatarPath]);
      if (error) console.error("Unable to remove profile photo after account deletion.");
    } catch {
      console.error("Unable to remove profile photo after account deletion.");
    }
  }
  res.json({
    message: "Your account was deleted. Required transaction history was retained with personal details removed.",
  });
});

export default router;
