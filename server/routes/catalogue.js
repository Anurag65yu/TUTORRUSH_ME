const express = require("express");
const Subject = require("../models/Subject");
const Topic = require("../models/Topic");
const { requireAuth, requireRoles } = require("../middleware/auth");
const { HttpError, idParam } = require("../utils/http");

const router = express.Router();

router.get("/subjects", async (req, res) => {
  const subjects = await Subject.find({ isActive: true })
    .sort({ name: 1 })
    .lean();
  res.json({ subjects });
});

router.get("/subjects/:subjectId/topics", async (req, res) => {
  const subjectId = idParam(req.params.subjectId);
  const subject = await Subject.findOne({ _id: subjectId, isActive: true });
  if (!subject) {
    throw new HttpError(404, "Subject not found.");
  }
  const topics = await Topic.find({ subjectId, isActive: true })
    .sort({ name: 1 })
    .lean();
  res.json({ topics });
});

router.post(
  "/subjects",
  requireAuth,
  requireRoles("ADMIN"),
  async (req, res) => {
    const subject = await Subject.create(req.body || {});
    res.status(201).json({ subject });
  }
);

router.patch(
  "/subjects/:id",
  requireAuth,
  requireRoles("ADMIN"),
  async (req, res) => {
    const allowed = ["name", "slug", "description", "isActive"];
    const update = Object.fromEntries(
      allowed.filter(key => Object.hasOwn(req.body || {}, key))
        .map(key => [key, req.body[key]])
    );
    if (!Object.keys(update).length) {
      throw new HttpError(400, "No subject fields supplied.");
    }
    const subject = await Subject.findByIdAndUpdate(
      idParam(req.params.id),
      update,
      { new: true, runValidators: true }
    );
    if (!subject) {
      throw new HttpError(404, "Subject not found.");
    }
    res.json({ subject });
  }
);

router.post(
  "/subjects/:subjectId/topics",
  requireAuth,
  requireRoles("ADMIN"),
  async (req, res) => {
    const subjectId = idParam(req.params.subjectId);
    if (!(await Subject.exists({ _id: subjectId }))) {
      throw new HttpError(404, "Subject not found.");
    }
    const topic = await Topic.create({ ...(req.body || {}), subjectId });
    res.status(201).json({ topic });
  }
);

router.patch(
  "/topics/:id",
  requireAuth,
  requireRoles("ADMIN"),
  async (req, res) => {
    const allowed = ["name", "slug", "description", "isActive"];
    const update = Object.fromEntries(
      allowed.filter(key => Object.hasOwn(req.body || {}, key))
        .map(key => [key, req.body[key]])
    );
    if (!Object.keys(update).length) {
      throw new HttpError(400, "No topic fields supplied.");
    }
    const topic = await Topic.findByIdAndUpdate(
      idParam(req.params.id),
      update,
      { new: true, runValidators: true }
    );
    if (!topic) {
      throw new HttpError(404, "Topic not found.");
    }
    res.json({ topic });
  }
);

module.exports = router;
