import assert from "node:assert/strict";
import test from "node:test";
import { summarizeTutorEarnings } from "../services/payoutLedger.js";

test("available earnings subtract paid and open withdrawal requests", () => {
  assert.deepEqual(
    summarizeTutorEarnings(20_000, [
      { _id: "REQUESTED", amountPaise: 2_000, count: 1 },
      { _id: "APPROVED", amountPaise: 3_000, count: 2 },
      { _id: "PAID", amountPaise: 5_000, count: 1 },
      { _id: "REJECTED", amountPaise: 4_000, count: 3 },
    ], 4),
    {
      grossEarnedPaise: 20_000,
      simulatedEarnedPaise: 0,
      totalEarnedPaise: 20_000,
      paidWithdrawalsPaise: 5_000,
      reservedWithdrawalsPaise: 5_000,
      availablePaise: 10_000,
      successfulPaymentCount: 4,
      simulatedPaymentCount: 0,
      pendingWithdrawalCount: 1,
      approvedWithdrawalCount: 2,
    }
  );
});

test("reserved requests cannot make the available earnings balance negative", () => {
  const totals = summarizeTutorEarnings(1_000, [
    { _id: "REQUESTED", amountPaise: 2_000, count: 1 },
    { _id: "PAID", amountPaise: 500, count: 1 },
  ]);
  assert.equal(totals.availablePaise, 0);
});

test("simulated payments are reported but never increase withdrawable earnings", () => {
  const totals = summarizeTutorEarnings(
    1_000,
    [{ _id: "REQUESTED", amountPaise: 250, count: 1 }],
    1,
    9_000,
    3
  );
  assert.equal(totals.grossEarnedPaise, 1_000);
  assert.equal(totals.simulatedEarnedPaise, 9_000);
  assert.equal(totals.totalEarnedPaise, 10_000);
  assert.equal(totals.availablePaise, 750);
  assert.equal(totals.simulatedPaymentCount, 3);
});

test("earnings summary rejects totals outside the safe integer range", () => {
  assert.throws(
    () => summarizeTutorEarnings(Number.MAX_SAFE_INTEGER + 1, []),
    RangeError
  );
  assert.throws(
    () => summarizeTutorEarnings(100, [
      { _id: "PAID", amountPaise: 100, count: Number.MAX_SAFE_INTEGER + 1 },
    ]),
    RangeError
  );
  assert.throws(
    () => summarizeTutorEarnings(100, [], 0, Number.MAX_SAFE_INTEGER + 1),
    RangeError
  );
});
