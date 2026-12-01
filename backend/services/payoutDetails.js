import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { HttpError } from "../utils/http.js";

function encryptionKey() {
  const configuredKey = process.env.PAYOUT_DETAILS_ENCRYPTION_KEY;
  if (!/^[\da-f]{64}$/i.test(configuredKey || "")) {
    throw new HttpError(503, "Payout processing is temporarily unavailable.");
  }
  return Buffer.from(configuredKey, "hex");
}

function encryptPayoutDetails(details) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(details), "utf8"),
    cipher.final(),
  ]);
  return {
    payoutDetailsCiphertext: ciphertext.toString("base64"),
    payoutDetailsIv: iv.toString("base64"),
    payoutDetailsAuthTag: cipher.getAuthTag().toString("base64"),
  };
}

function decryptPayoutDetails(request) {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(request.payoutDetailsIv, "base64")
  );
  decipher.setAuthTag(Buffer.from(request.payoutDetailsAuthTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(request.payoutDetailsCiphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext);
}

function validatePayoutDetails(method, details) {
  if (!["UPI", "BANK"].includes(method)) {
    throw new HttpError(400, "Payout method must be UPI or BANK.");
  }
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    throw new HttpError(400, "Payout details are required.");
  }
  const beneficiaryName = typeof details.beneficiaryName === "string"
    ? details.beneficiaryName.trim()
    : "";
  if (beneficiaryName.length < 2 || beneficiaryName.length > 120) {
    throw new HttpError(400, "Enter a beneficiary name between 2 and 120 characters.");
  }

  if (method === "UPI") {
    const upiId = typeof details.upiId === "string"
      ? details.upiId.trim()
      : "";
    if (!/^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,100}$/.test(upiId)) {
      throw new HttpError(400, "Enter a valid UPI ID.");
    }
    return {
      normalized: { beneficiaryName, upiId },
      destinationLabel: `${upiId.slice(0, 1)}***@${upiId.split("@")[1]}`,
    };
  }

  if (method === "BANK") {
    const accountNumber = typeof details.accountNumber === "string"
      ? details.accountNumber.replace(/\s/g, "")
      : "";
    const ifsc = typeof details.ifsc === "string"
      ? details.ifsc.trim().toUpperCase()
      : "";
    const bankName = typeof details.bankName === "string"
      ? details.bankName.trim()
      : "";
    if (!/^\d{6,34}$/.test(accountNumber)) {
      throw new HttpError(400, "Enter a valid bank account number.");
    }
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
      throw new HttpError(400, "Enter a valid 11-character IFSC code.");
    }
    if (bankName.length > 120) {
      throw new HttpError(400, "Bank name must be 120 characters or fewer.");
    }
    return {
      normalized: { beneficiaryName, accountNumber, ifsc, bankName },
      destinationLabel: `${bankName ? `${bankName} · ` : ""}Account ending ${accountNumber.slice(-4)}`,
    };
  }
}

export {
  decryptPayoutDetails,
  encryptPayoutDetails,
  validatePayoutDetails,
};
