const express = require("express");
const Notification = require("../models/Notification");
const { requireAuth } = require("../middleware/auth");
const { HttpError, idParam, pageOptions } = require("../utils/http");

const router = express.Router();

router.get("/", requireAuth, async (req, res) => {
  const { page, limit, skip } = pageOptions(req.query);
  const filter = { userId: req.user.id };
  if (req.query.isRead !== undefined) {
    if (!["true", "false"].includes(req.query.isRead)) {
      throw new HttpError(400, "isRead must be true or false.");
    }
    filter.isRead = req.query.isRead === "true";
  }
  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: req.user.id, isRead: false }),
  ]);
  res.json({ notifications, page, limit, total, unreadCount });
});

router.patch("/:id/read", requireAuth, async (req, res) => {
  const notification = await Notification.findOneAndUpdate(
    { _id: idParam(req.params.id), userId: req.user.id, isRead: false },
    { $set: { isRead: true, readAt: new Date() } },
    { new: true }
  );
  const alreadyRead = notification || await Notification.findOne({
    _id: idParam(req.params.id),
    userId: req.user.id,
  });
  if (!alreadyRead) throw new HttpError(404, "Notification not found.");
  res.json({ notification: alreadyRead });
});

router.post("/read-all", requireAuth, async (req, res) => {
  const now = new Date();
  const result = await Notification.updateMany(
    { userId: req.user.id, isRead: false },
    { $set: { isRead: true, readAt: now } }
  );
  res.json({ updatedCount: result.modifiedCount });
});

module.exports = router;
