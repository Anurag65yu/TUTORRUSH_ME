import assert from "node:assert/strict";
import test from "node:test";
import { canReadMeetingLink } from "../routes/sessions.js";

test("students can read an online meeting link after the tutor starts the session", () => {
  const session = {
    status: "IN_PROGRESS",
    scheduledStart: new Date("2026-11-04T10:00:00.000Z"),
    scheduledEnd: new Date("2026-11-04T11:00:00.000Z"),
  };
  assert.equal(
    canReadMeetingLink(session, new Date("2026-11-04T08:00:00.000Z")),
    true
  );
});

test("scheduled meeting links remain hidden outside the allowed join window", () => {
  const session = {
    status: "SCHEDULED",
    scheduledStart: new Date("2026-11-04T10:00:00.000Z"),
    scheduledEnd: new Date("2026-11-04T11:00:00.000Z"),
  };
  assert.equal(
    canReadMeetingLink(session, new Date("2026-11-04T08:00:00.000Z")),
    false
  );
  assert.equal(
    canReadMeetingLink(session, new Date("2026-11-04T09:45:00.000Z")),
    true
  );
});
