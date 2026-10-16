const express = require("express");
const Student = require("../models/Student");
const User = require("../models/User");
const { requireAuth, requireVerifiedEmail } = require("../middleware/auth");
const { HttpError, publicUser } = require("../utils/http");

const router = express.Router();
const studentFields = [
  "educationLevel",
  "institution",
  "location",
  "preferredTeachingModes",
  "learningPreferences",
];

function pick(source, fields) {
  return Object.fromEntries(
    fields.filter(field => Object.hasOwn(source || {}, field))
      .map(field => [field, source[field]])
  );
}

router.get("/profile", requireAuth, async (req, res) => {
  const [student, user] = await Promise.all([
    Student.findOne({ userId: req.user.id }),
    User.findById(req.user.id),
  ]);
  res.json({ profile: student, user: publicUser(user) });
});

router.put(
  "/profile",
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const update = pick(req.body, studentFields);
    if (!Object.keys(update).length) {
      throw new HttpError(400, "Provide at least one student profile field.");
    }
    const profile = await Student.findOneAndUpdate(
      { userId: req.user.id },
      { $set: update, $setOnInsert: { userId: req.user.id } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    );
    await User.updateOne(
      { _id: req.user.id },
      { $addToSet: { roles: "STUDENT" } }
    );
    res.json({ profile });
  }
);

module.exports = router;
