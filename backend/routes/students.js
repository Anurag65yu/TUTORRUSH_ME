import { requireAuth, requireVerifiedEmail } from "../middleware/auth.js";
import { HttpError, publicUser } from "../utils/http.js";
import express from "express";
import Student from "../models/Student.js";
import User from "../models/User.js";
import { validateCoordinates } from "../utils/location.js";

const router = express.Router();
const studentFields = [
  "educationLevel",
  "institution",
  "location",
  "preferredTeachingModes",
  "subjects",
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
    if (update.location) validateCoordinates(update.location);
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

export default router;
