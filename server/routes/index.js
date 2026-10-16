const express = require("express");

const router = express.Router();
router.use("/auth", require("./auth"));
router.use("/students", require("./students"));
router.use("/tutors", require("./tutors"));
router.use("/catalogue", require("./catalogue"));
router.use("/requirements", require("./requirements"));
router.use("/bookings", require("./bookings"));
router.use("/reviews", require("./reviews"));
router.use("/payments", require("./payments"));
router.use("/sessions", require("./sessions"));
router.use("/notifications", require("./notifications"));
router.use("/admin", require("./admin"));

module.exports = router;
