import express from "express";
import authRouter from "./auth.js";
import studentsRouter from "./students.js";
import tutorsRouter from "./tutors.js";
import catalogueRouter from "./catalogue.js";
import requirementsRouter from "./requirements.js";
import bookingsRouter from "./bookings.js";
import reviewsRouter from "./reviews.js";
import paymentsRouter from "./payments.js";
import sessionsRouter from "./sessions.js";
import notificationsRouter from "./notifications.js";
import adminRouter from "./admin.js";

const router = express.Router();
router.use("/auth", authRouter);
router.use("/students", studentsRouter);
router.use("/tutors", tutorsRouter);
router.use("/catalogue", catalogueRouter);
router.use("/requirements", requirementsRouter);
router.use("/bookings", bookingsRouter);
router.use("/reviews", reviewsRouter);
router.use("/payments", paymentsRouter);
router.use("/sessions", sessionsRouter);
router.use("/notifications", notificationsRouter);
router.use("/admin", adminRouter);

export default router;
