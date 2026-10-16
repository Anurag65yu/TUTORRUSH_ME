const nodemailer = require("nodemailer");
const { HttpError } = require("./http");

function getTransport() {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, EMAIL_FROM } =
    process.env;
  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !EMAIL_FROM) {
    throw new HttpError(
      503,
      "Email delivery is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS and EMAIL_FROM."
    );
  }

  return {
    transport: nodemailer.createTransport({
      host: SMTP_HOST,
      port: Number(SMTP_PORT),
      secure: Number(SMTP_PORT) === 465,
      auth: { user: SMTP_USER, pass: SMTP_PASS },
    }),
    from: EMAIL_FROM,
  };
}

async function sendAccountLink({ to, subject, heading, url, expiry }) {
  const { transport, from } = getTransport();
  await transport.sendMail({
    from,
    to,
    subject,
    text: `${heading}\n\nUse this one-time link within ${expiry}:\n${url}\n\nIf you did not request this, ignore this email.`,
    html: `<p>${heading}</p><p><a href="${url}">Continue</a></p><p>This one-time link expires in ${expiry}. If you did not request this, ignore this email.</p>`,
  });
}

function accountLink(path, token) {
  const base = process.env.APP_PUBLIC_URL;
  if (!base) {
    throw new HttpError(503, "APP_PUBLIC_URL is not configured.");
  }
  return new URL(`${path}?token=${encodeURIComponent(token)}`, base).toString();
}

module.exports = { accountLink, sendAccountLink };
