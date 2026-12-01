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
  const isPasswordReset = subject.toLowerCase().includes("password");
  const buttonLabel = isPasswordReset ? "Reset password" : "Continue";
  await sendEmail({
    to,
    subject,
    text: `${heading}\n\nUse this one-time link within ${expiry}:\n${url}\n\nIf you did not request this, ignore this email.`,
    html: accountEmailHtml({
      eyebrow: "TutorRush account security",
      heading,
      message: isPasswordReset
        ? "We received a request to reset the password for your TutorRush account."
        : "Use the secure link below to continue with your TutorRush account.",
      buttonLabel,
      url,
      expiry,
      safetyNote: "If you did not request a password reset, you can ignore this email. Your password will not change unless you use this link.",
    }),
  });
}

function accountEmailHtml({
  eyebrow,
  heading,
  message,
  buttonLabel,
  url,
  expiry,
  safetyNote,
}) {
  const safeEyebrow = escapeHtml(eyebrow);
  const safeHeading = escapeHtml(heading);
  const safeMessage = escapeHtml(message);
  const safeButtonLabel = escapeHtml(buttonLabel);
  const safeUrl = escapeHtml(url);
  const safeExpiry = escapeHtml(expiry);
  const safeSafetyNote = escapeHtml(safetyNote);
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <title>${safeHeading}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f4f6fb;color:#172033;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${safeMessage}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f6fb;">
      <tr>
        <td align="center" style="padding:40px 16px;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;">
            <tr>
              <td style="padding:0 0 20px;text-align:center;">
                <span style="color:#172033;font-size:25px;font-weight:700;letter-spacing:-0.6px;">Tutor<span style="color:#5146e5;">Rush</span></span>
              </td>
            </tr>
            <tr>
              <td style="padding:40px 42px 36px;background-color:#ffffff;border:1px solid #e5e9f2;border-radius:16px;">
                <p style="margin:0 0 12px;color:#5146e5;font-size:12px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;">${safeEyebrow}</p>
                <h1 style="margin:0 0 16px;color:#172033;font-size:28px;line-height:1.25;">${safeHeading}</h1>
                <p style="margin:0 0 26px;color:#64748b;font-size:16px;line-height:1.7;">${safeMessage}</p>
                <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 24px;">
                  <tr>
                    <td align="center" style="border-radius:8px;background-color:#5146e5;">
                      <a href="${safeUrl}" style="display:inline-block;padding:14px 24px;border:1px solid #5146e5;border-radius:8px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;">${safeButtonLabel}</a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0 0 8px;color:#64748b;font-size:13px;line-height:1.6;">This secure link expires in ${safeExpiry}.</p>
                <p style="margin:0;color:#64748b;font-size:13px;line-height:1.6;">${safeSafetyNote}</p>
                <hr style="height:1px;margin:26px 0;border:0;background-color:#e5e9f2;">
                <p style="margin:0 0 8px;color:#64748b;font-size:12px;line-height:1.6;">If the button does not work, copy and paste this link into your browser:</p>
                <p style="margin:0;word-break:break-all;color:#5146e5;font-size:12px;line-height:1.6;"><a href="${safeUrl}" style="color:#5146e5;text-decoration:underline;">${safeUrl}</a></p>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 12px 0;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6;">TutorRush · Account security</td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function sendVerificationEmail({ to, name, url, expiry }) {
  const greetingName = name || "there";
  const message = `Hi ${greetingName}, welcome to TutorRush. Confirm your email address to secure your account and continue.`;
  await sendEmail({
    to,
    subject: "Verify your TutorRush email",
    text: `${message}\n\nVerify your address:\n${url}\n\nThis link expires in ${expiry}. If you did not create a TutorRush account, ignore this email.`,
    html: accountEmailHtml({
      eyebrow: "Welcome to TutorRush",
      heading: "Verify your email address",
      message,
      buttonLabel: "Verify email address",
      url,
      expiry,
      safetyNote: "If you did not create a TutorRush account, you can ignore this email.",
    }),
  });
}

async function sendPasswordChangedEmail({ to, name }) {
  const safeName = escapeHtml(name || "there");
  await sendEmail({
    to,
    subject: "Your TutorRush password was changed",
    text: `Hi ${name || "there"},\n\nThe password for your TutorRush account was changed successfully. If you did not make this change, reset your password immediately using the Forgot password link on the TutorRush sign-in page and contact support.`,
    html: `<!doctype html>
<html lang="en">
  <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>Password changed</title></head>
  <body style="margin:0;padding:0;background-color:#f4f6fb;color:#172033;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f4f6fb;">
      <tr><td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;">
          <tr><td style="padding:0 0 20px;text-align:center;"><span style="color:#172033;font-size:25px;font-weight:700;letter-spacing:-0.6px;">Tutor<span style="color:#5146e5;">Rush</span></span></td></tr>
          <tr><td style="padding:40px 42px 36px;background-color:#ffffff;border:1px solid #e5e9f2;border-radius:16px;">
            <p style="margin:0 0 12px;color:#5146e5;font-size:12px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;">Account security</p>
            <h1 style="margin:0 0 16px;color:#172033;font-size:28px;line-height:1.25;">Password changed</h1>
            <p style="margin:0 0 16px;color:#64748b;font-size:16px;line-height:1.7;">Hi ${safeName}, the password for your TutorRush account was changed successfully.</p>
            <p style="margin:0;color:#64748b;font-size:14px;line-height:1.7;">If you did not make this change, reset your password immediately from the TutorRush sign-in page and contact support.</p>
          </td></tr>
          <tr><td style="padding:20px 12px 0;text-align:center;color:#94a3b8;font-size:12px;line-height:1.6;">TutorRush · Account security</td></tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`,
  });
}

function accountLink(path, token) {
  const base = process.env.APP_PUBLIC_URL;
  if (!base) {
    throw new HttpError(503, "APP_PUBLIC_URL is not configured.");
  }
  return new URL(`${path}?token=${encodeURIComponent(token)}`, base).toString();
}

export {
  accountLink,
  sendAccountLink,
  sendEmail,
  sendPasswordChangedEmail,
  sendVerificationEmail,
};
