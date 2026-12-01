import Appointment from "../models/Appointment.js";
import Session from "../models/Session.js";

const activeTutorCommitmentFilter = (tutorId, now = new Date()) => ({
  ...(tutorId ? { tutorId } : {}),
  $or: [
    {
      status: { $in: ["ACCEPTED", "CONFIRMED"] },
      scheduledEnd: { $gt: now },
    },
    { status: { $in: ["IN_PROGRESS", "SESSION_COMPLETED"] } },
    {
      status: "COMPLETED",
      paymentStatus: { $in: ["PENDING", "FAILED"] },
    },
  ],
});

const activeStudentAppointmentFilter = (
  studentId,
  now = new Date(),
  excludeAppointmentId
) => ({
  studentId,
  ...(excludeAppointmentId ? { _id: { $ne: excludeAppointmentId } } : {}),
  $or: [
    { status: "PENDING" },
    {
      status: { $in: ["ACCEPTED", "CONFIRMED"] },
      scheduledEnd: { $gt: now },
    },
    { status: { $in: ["IN_PROGRESS", "SESSION_COMPLETED"] } },
    {
      status: "COMPLETED",
      paymentStatus: { $in: ["PENDING", "FAILED"] },
    },
  ],
});

async function hasActiveTutorCommitment(tutorId, dbSession) {
  const query = Appointment.exists(activeTutorCommitmentFilter(tutorId));
  if (dbSession) query.session(dbSession);
  return Boolean(await query);
}

async function hasActiveStudentAppointment(
  studentId,
  dbSession,
  excludeAppointmentId
) {
  const query = Appointment.exists(
    activeStudentAppointmentFilter(studentId, new Date(), excludeAppointmentId)
  );
  if (dbSession) query.session(dbSession);
  return Boolean(await query);
}

const appointmentCompletionPolicy =
  process.env.APPOINTMENT_COMPLETION_POLICY || "PAYMENT_REQUIRED";

if (!["PAYMENT_REQUIRED", "SESSION_END"].includes(appointmentCompletionPolicy)) {
  throw new Error(
    "APPOINTMENT_COMPLETION_POLICY must be PAYMENT_REQUIRED or SESSION_END."
  );
}

function calculateFinalAmountPaise(hourlyRatePaise, billableDurationMs) {
  if (
    !Number.isSafeInteger(hourlyRatePaise) ||
    hourlyRatePaise < 1 ||
    !Number.isSafeInteger(billableDurationMs) ||
    billableDurationMs < 1
  ) {
    throw new RangeError("A positive integer rate and duration are required.");
  }
  const numerator = BigInt(hourlyRatePaise) * BigInt(billableDurationMs);
  const amountBigInt = (numerator + 1_800_000n) / 3_600_000n;
  const roundedAmount = amountBigInt > 0n ? amountBigInt : 1n;
  if (roundedAmount > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError("Calculated session amount exceeds the supported range.");
  }
  return Number(roundedAmount);
}

async function createSessionForAppointment(appointment, dbSession) {
  const created = await Session.create(
    [{
      appointmentId: appointment._id,
      studentId: appointment.studentId,
      tutorId: appointment.tutorId,
      teachingMode: appointment.teachingMode,
      scheduledStart: appointment.scheduledStart,
      scheduledEnd: appointment.scheduledEnd,
      location: appointment.location
        ? {
          city: appointment.location.city,
          state: appointment.location.state,
          country: appointment.location.country,
          address: appointment.location.address,
        }
        : undefined,
    }],
    { session: dbSession }
  );
  return created[0];
}

export {
  activeTutorCommitmentFilter,
  activeStudentAppointmentFilter,
  hasActiveStudentAppointment,
  appointmentCompletionPolicy,
  calculateFinalAmountPaise,
  createSessionForAppointment,
  hasActiveTutorCommitment,
};
