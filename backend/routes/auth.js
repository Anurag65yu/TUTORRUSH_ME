const bcrypt = require("bcryptjs");
const express = require("express");
const AuthSession = require("../models/AuthSession");
const User = require("../models/User");
const { requireAuth } = require("../middleware/auth");
const { createSession, hashToken, randomToken } = require("../utils/auth");
const { accountLink, sendAccountLink } = require("../utils/mail");
const { HttpError, publicUser } = require("../utils/http");

const router = express.Router();
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000;
const EMAIL_VERIFY_TTL_MS = 24 * 60 * 60 * 1000;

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
    await sendAccountLink({
      to: user.email,
      subject: "Verify your TutorRush email",
      heading: "Verify your TutorRush email address.",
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

router.post("/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string") {
    throw new HttpError(400, "Email and password are required.");
  }
  const user = await User.findOne({ email: email.trim().toLowerCase() })
    .select("+passwordHash");
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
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
  res.json({ message: "Password has been reset. Sign in again." });
});

router.post("/change-password", requireAuth, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  validatePassword(newPassword);
  const user = await User.findById(req.user.id).select("+passwordHash");
  if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new HttpError(401, "Current password is incorrect.");
  }

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();
  await AuthSession.updateMany(
    { userId: user._id, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  res.json({ message: "Password changed. Sign in again." });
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
  const user = await User.findByIdAndUpdate(
    req.user.id,
    { $set: update },
    { new: true, runValidators: true }
  );
  res.json({ user: publicUser(user) });
});

module.exports = router;
