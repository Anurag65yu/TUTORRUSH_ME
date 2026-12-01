import assert from "node:assert/strict";
import test from "node:test";
import {
  decryptPayoutDetails,
  encryptPayoutDetails,
  validatePayoutDetails,
} from "../services/payoutDetails.js";
import WithdrawalRequest from "../models/WithdrawalRequest.js";

test("payout details are encrypted and can be decrypted for authorized processing", () => {
  const previousKey = process.env.PAYOUT_DETAILS_ENCRYPTION_KEY;
  process.env.PAYOUT_DETAILS_ENCRYPTION_KEY = "a".repeat(64);
  try {
    const details = {
      beneficiaryName: "Tutor Example",
      upiId: "tutor@examplebank",
    };
    const encrypted = encryptPayoutDetails(details);
    assert.equal(encrypted.payoutDetailsCiphertext.includes(details.upiId), false);
    assert.deepEqual(decryptPayoutDetails(encrypted), details);
    assert.throws(() =>
      decryptPayoutDetails({
        ...encrypted,
        payoutDetailsCiphertext: Buffer.from("tampered").toString("base64"),
      })
    );
  } finally {
    if (previousKey === undefined) {
      delete process.env.PAYOUT_DETAILS_ENCRYPTION_KEY;
    } else {
      process.env.PAYOUT_DETAILS_ENCRYPTION_KEY = previousKey;
    }
  }
});

test("payout detail validation normalizes UPI and bank destinations", () => {
  const upi = validatePayoutDetails("UPI", {
    beneficiaryName: " Tutor Example ",
    upiId: "tutor@examplebank",
  });
  assert.deepEqual(upi.normalized, {
    beneficiaryName: "Tutor Example",
    upiId: "tutor@examplebank",
  });
  assert.equal(upi.destinationLabel, "t***@examplebank");

  const bank = validatePayoutDetails("BANK", {
    beneficiaryName: "Tutor Example",
    accountNumber: "1234 5678",
    ifsc: "abcd0123456",
    bankName: "Example Bank",
  });
  assert.deepEqual(bank.normalized, {
    beneficiaryName: "Tutor Example",
    accountNumber: "12345678",
    ifsc: "ABCD0123456",
    bankName: "Example Bank",
  });
  assert.equal(bank.destinationLabel, "Example Bank · Account ending 5678");
});

test("payout details reject malformed identifiers", () => {
  assert.throws(
    () => validatePayoutDetails("UPI", {
      beneficiaryName: "Tutor Example",
      upiId: "not-an-upi",
    }),
    /valid UPI ID/
  );
  assert.throws(
    () => validatePayoutDetails("BANK", {
      beneficiaryName: "Tutor Example",
      accountNumber: "12345678",
      ifsc: "bad",
    }),
    /valid 11-character IFSC/
  );
  assert.throws(
    () => validatePayoutDetails("WALLET", {}),
    /must be UPI or BANK/
  );
});

test("payout destination ciphertext is excluded from normal model queries", () => {
  for (const field of [
    "payoutDetailsCiphertext",
    "payoutDetailsIv",
    "payoutDetailsAuthTag",
  ]) {
    assert.equal(WithdrawalRequest.schema.path(field).options.select, false);
  }
});
