const Razorpay = require("razorpay");
const crypto = require("node:crypto");
const { HttpError } = require("../utils/http");

function razorpayClient() {
  if (!process.env.RAZORPAY_KEY_ID || !process.env.RAZORPAY_KEY_SECRET) {
    throw new HttpError(
      503,
      "Razorpay is not configured. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET."
    );
  }
  return new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID,
    key_secret: process.env.RAZORPAY_KEY_SECRET,
  });
}

function verifyPaymentSignature(orderId, paymentId, signature) {
  const secret = process.env.RAZORPAY_KEY_SECRET;
  if (!secret) {
    throw new HttpError(503, "Razorpay is not configured.");
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  let supplied;
  try {
    supplied = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return supplied.length === expected.length &&
    crypto.timingSafeEqual(supplied, expected);
}

function verifyWebhookSignature(body, signature) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new HttpError(503, "Razorpay webhook is not configured.");
  }
  const expected = crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest();
  let supplied;
  try {
    supplied = Buffer.from(signature, "hex");
  } catch {
    return false;
  }
  return supplied.length === expected.length &&
    crypto.timingSafeEqual(supplied, expected);
}

module.exports = {
  razorpayClient,
  verifyPaymentSignature,
  verifyWebhookSignature,
};
