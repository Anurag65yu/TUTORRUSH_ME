import assert from "node:assert/strict";
import test from "node:test";
import {
  sendAccountLink,
  sendPasswordChangedEmail,
  sendVerificationEmail,
} from "../utils/mail.js";

async function captureEmail(send) {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFrom = process.env.EMAIL_FROM;
  let payload;

  process.env.RESEND_API_KEY = "test-key";
  process.env.EMAIL_FROM = "TutorRush <test@example.com>";
  globalThis.fetch = async (_url, options) => {
    payload = JSON.parse(options.body);
    return { ok: true };
  };

  try {
    await send();
    return payload;
  } finally {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalApiKey;
    if (originalFrom === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = originalFrom;
  }
}

test("verification email is branded and escapes personalized content and links once", async () => {
  const email = await captureEmail(() => sendVerificationEmail({
    to: "learner@example.com",
    name: "A&B",
    url: "https://tutorrush.example/verify?token=one&next=profile",
    expiry: "24 hours",
  }));

  assert.equal(email.subject, "Verify your TutorRush email");
  assert.match(email.html, /TutorRush/);
  assert.match(email.html, /Hi A&amp;B/);
  assert.match(email.html, /token=one&amp;next=profile/);
  assert.doesNotMatch(email.html, /amp;amp;/);
});

test("password reset email contains a branded one-time action", async () => {
  const email = await captureEmail(() => sendAccountLink({
    to: "learner@example.com",
    subject: "Reset your TutorRush password",
    heading: "Reset your TutorRush password.",
    url: "https://tutorrush.example/reset?token=one",
    expiry: "1 hour",
  }));

  assert.match(email.html, /Reset password/);
  assert.match(email.html, /expires in 1 hour/);
  assert.match(email.text, /one-time link/);
});

test("password change notice contains no password or reset token", async () => {
  const email = await captureEmail(() => sendPasswordChangedEmail({
    to: "learner@example.com",
    name: "A&B",
  }));

  assert.match(email.subject, /password was changed/);
  assert.match(email.html, /Hi A&amp;B/);
  assert.doesNotMatch(email.html, /href=/);
  assert.doesNotMatch(email.text, /token=/i);
});
