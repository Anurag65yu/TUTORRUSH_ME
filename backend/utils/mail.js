import { HttpError } from "./http.js";

function getEmailConfig() {
  const { RESEND_API_KEY, EMAIL_FROM } = process.env;
  if (!RESEND_API_KEY || !EMAIL_FROM) {
    throw new HttpError(
      503,
      "Email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM."
    );
  }

  return { apiKey: RESEND_API_KEY, from: EMAIL_FROM };
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[character]);
}

async function sendEmail({ to, subject, text, html }) {
  const { apiKey, from } = getEmailConfig();
  let response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, text, html }),
    });
  } catch (error) {
    console.error("Email provider request failed:", error.message);
    throw new HttpError(503, "Email delivery is temporarily unavailable.");
  }
  if (!response.ok) {
    console.error("Email provider rejected the request:", response.status);
    throw new HttpError(503, "Email delivery is temporarily unavailable.");
  }
}

async function sendAccountLink({ to, subject, heading, url, expiry }) {
  const safeHeading = escapeHtml(heading);
  const safeUrl = escapeHtml(url);
  const safeExpiry = escapeHtml(expiry);
  await sendEmail({
    to,
    subject,
    text: `${heading}\n\nUse this one-time link within ${expiry}:\n${url}\n\nIf you did not request this, ignore this email.`,
    html: `<p>${safeHeading}</p><p><a href="${safeUrl}">Continue</a></p><p>This one-time link expires in ${safeExpiry}. If you did not request this, ignore this email.</p>`,
  });
}

function accountLink(path, token) {
  const base = process.env.APP_PUBLIC_URL;
  if (!base) {
    throw new HttpError(503, "APP_PUBLIC_URL is not configured.");
  }
  return new URL(`${path}?token=${encodeURIComponent(token)}`, base).toString();
}

export { accountLink, sendAccountLink, sendEmail };
