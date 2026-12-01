import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import LearningRequirement from "../models/LearningRequirement.js";
import Session from "../models/Session.js";
import Student from "../models/Student.js";
import Tutor from "../models/Tutor.js";
import {
  activeStudentAppointmentFilter,
  activeTutorCommitmentFilter,
  calculateFinalAmountPaise,
} from "../services/appointmentLifecycle.js";
import {
  validateFreshLocation,
  validateLocationAccuracy,
  validateOfflineAcceptanceLocation,
} from "../utils/location.js";

test("online and offline appointments validate when optional coordinates are omitted or present", async () => {
  const start = new Date(Date.now() + 60 * 60_000);
  const shared = {
    studentId: new mongoose.Types.ObjectId(),
    tutorId: new mongoose.Types.ObjectId(),
    requirementId: new mongoose.Types.ObjectId(),
    scheduledStart: start,
    scheduledEnd: new Date(start.getTime() + 60 * 60_000),
    durationMinutes: 60,
    hourlyRatePaise: 10_000,
    amountPaise: 10_000,
    currency: "INR",
  };

  await new Appointment({ ...shared, teachingMode: "ONLINE" }).validate();
  await new Appointment({
    ...shared,
    teachingMode: "OFFLINE",
    location: {
      city: "Test city",
      coordinates: {
        type: "Point",
        coordinates: [77.6, 12.9],
      },
      coordinatesCapturedAt: new Date(),
    },
  }).validate();
});

test("student, tutor, and online requirement documents validate without optional coordinates", async () => {
  const userId = new mongoose.Types.ObjectId();
  const student = new Student({ userId });
  const tutor = new Tutor({
    userId: new mongoose.Types.ObjectId(),
    teachingModes: ["ONLINE"],
    pricing: { hourlyRatePaise: 10_000 },
  });
  const requirement = new LearningRequirement({
    studentId: userId,
    subjectId: new mongoose.Types.ObjectId(),
    topicId: new mongoose.Types.ObjectId(),
    difficulty: "BEGINNER",
    durationMinutes: 60,
    budget: { maxAmountPaise: 10_000 },
    teachingMode: "ONLINE",
  });

  await Promise.all([
    student.validate(),
    tutor.validate(),
    requirement.validate(),
  ]);
});

test("session activity records participant actions with server timestamps and actor roles", async () => {
  const start = new Date(Date.now() + 60 * 60_000);
  const actorId = new mongoose.Types.ObjectId();
  const session = new Session({
    appointmentId: new mongoose.Types.ObjectId(),
    studentId: new mongoose.Types.ObjectId(),
    tutorId: new mongoose.Types.ObjectId(),
    teachingMode: "ONLINE",
    scheduledStart: start,
    scheduledEnd: new Date(start.getTime() + 60 * 60_000),
    actualStart: new Date(),
    startedBy: actorId,
    startedByRole: "STUDENT",
    activity: [{
      type: "SESSION_STARTED",
      actorId,
      actorRole: "STUDENT",
      occurredAt: new Date(),
    }],
  });

  await session.validate();
  assert.equal(session.status, "SCHEDULED");
  assert.equal(session.activity[0].actorRole, "STUDENT");
  assert.equal(session.startedBy.toString(), actorId.toString());

  session.activity[0].actorRole = "PAYER";
  await assert.rejects(session.validate(), /actorRole/);
});

test("session amount uses the agreed hourly paise rate and actual milliseconds", () => {
  assert.equal(calculateFinalAmountPaise(36_000, 30 * 60_000), 18_000);
  assert.equal(calculateFinalAmountPaise(10_000, 3_600_000), 10_000);
});

test("session amount rounds half paise upward and charges at least one paise", () => {
  assert.equal(calculateFinalAmountPaise(30_000, 180), 2);
  assert.equal(calculateFinalAmountPaise(10_000, 1), 1);
});

test("session amount rejects invalid rates, durations, and unsafe results", () => {
  assert.throws(() => calculateFinalAmountPaise(0, 1000), RangeError);
  assert.throws(() => calculateFinalAmountPaise(100, 0), RangeError);
  assert.throws(
    () => calculateFinalAmountPaise(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER),
    RangeError
  );
});

test("offline location validation requires a recent valid GPS point", () => {
  const now = new Date("2026-10-21T03:00:00.000Z");
  const location = {
    coordinates: {
      type: "Point",
      coordinates: [77.5946, 12.9716],
    },
  };

  assert.equal(
    validateFreshLocation(
      location,
      "2026-10-21T02:59:00.000Z",
      now
    ).toISOString(),
    "2026-10-21T02:59:00.000Z"
  );
  assert.throws(
    () => validateFreshLocation({}, undefined, now),
    /current browser location fix/
  );
  assert.throws(
    () => validateFreshLocation(
      location,
      "2026-10-21T02:54:59.000Z",
      now
    ),
    /current browser location fix/
  );
  assert.throws(
    () => validateFreshLocation(
      { coordinates: { type: "Point", coordinates: [181, 91] } },
      "2026-10-21T02:59:00.000Z",
      now
    ),
    /valid GeoJSON point/
  );
});

test("active tutor commitment filter holds accepted, in-progress, and unpaid sessions but not expired acceptances", () => {
  const tutorId = "507f1f77bcf86cd799439011";
  const now = new Date("2026-10-21T03:00:00.000Z");
  const filter = activeTutorCommitmentFilter(tutorId, now);

  assert.equal(filter.tutorId, tutorId);
  assert.equal(filter.$or.length, 3);
  assert.deepEqual(filter.$or[0], {
    status: { $in: ["ACCEPTED", "CONFIRMED"] },
    scheduledEnd: { $gt: now },
  });
  assert.deepEqual(filter.$or[1], {
    status: { $in: ["IN_PROGRESS", "SESSION_COMPLETED"] },
  });
  assert.deepEqual(filter.$or[2], {
    status: "COMPLETED",
    paymentStatus: { $in: ["PENDING", "FAILED"] },
  });
});

test("active student appointment filter holds pending, scheduled, in-progress, and unpaid appointments", () => {
  const studentId = "507f1f77bcf86cd799439011";
  const appointmentId = "507f1f77bcf86cd799439012";
  const now = new Date("2026-10-21T03:00:00.000Z");
  const filter = activeStudentAppointmentFilter(studentId, now, appointmentId);

  assert.equal(filter.studentId, studentId);
  assert.equal(filter._id.$ne, appointmentId);
  assert.deepEqual(filter.$or, [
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
  ]);
});

test("offline acceptance requires the tutor's fresh GPS fix near the saved destination", () => {
  const now = new Date("2026-10-21T03:00:00.000Z");
  const tutorFix = {
    coordinates: {
      type: "Point",
      coordinates: [77.5946, 12.9716],
    },
    accuracyMeters: 25,
    capturedAt: "2026-10-21T02:59:00.000Z",
  };

  assert.doesNotThrow(() =>
    validateOfflineAcceptanceLocation(
      tutorFix,
      [77.595, 12.972],
      now
    )
  );
  assert.throws(
    () => validateOfflineAcceptanceLocation(undefined, [77.595, 12.972], now),
    /accuracy of 1,000 metres/
  );
  assert.throws(
    () => validateOfflineAcceptanceLocation(
      { ...tutorFix, capturedAt: "2026-10-21T02:54:59.000Z" },
      [77.595, 12.972],
      now
    ),
    /current browser location fix/
  );
  assert.throws(
    () => validateOfflineAcceptanceLocation(
      tutorFix,
      [78.5, 13.5],
      now
    ),
    /more than 50 km/
  );
  assert.throws(
    () => validateLocationAccuracy(1000.1),
    /accuracy of 1,000 metres/
  );
});
