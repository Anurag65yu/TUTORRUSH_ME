import { HttpError } from "../utils/http.js";
import { sendEmail } from "../utils/mail.js";
import express from "express";

const router = express.Router();

router.post("/", async (req, res) => {
  const { name, email, subject, message } = req.body || {};
  if (
    typeof name !== "string" || name.trim().length < 2 || name.length > 100 ||
    typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof subject !== "string" || subject.trim().length < 2 || subject.length > 150 ||
    typeof message !== "string" || message.trim().length < 5 || message.length > 5000
  ) {
    throw new HttpError(400, "Provide a valid name, email, subject, and message.");
  }
  const recipient = process.env.ADMIN_EMAIL?.trim();
  if (!recipient) {
    throw new HttpError(503, "Contact form delivery is not configured.");
  }
  await sendEmail({
    to: recipient,
    subject: "TutorRush contact request",
    text: `From: ${name.trim()} <${email.trim()}>\nSubject: ${subject.trim()}\n\n${message.trim()}`,
  });
  res.status(202).json({ message: "Your message has been sent." });
});

export default router;
