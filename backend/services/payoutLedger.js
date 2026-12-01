function summarizeTutorEarnings(
  grossEarnedPaise,
  withdrawalRows,
  successfulPaymentCount = 0,
  simulatedEarnedPaise = 0,
  simulatedPaymentCount = 0
) {
  if (!Number.isSafeInteger(grossEarnedPaise) || grossEarnedPaise < 0) {
    throw new RangeError("Gross earnings must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(successfulPaymentCount) || successfulPaymentCount < 0) {
    throw new RangeError("Payment count must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(simulatedEarnedPaise) || simulatedEarnedPaise < 0) {
    throw new RangeError("Simulated earnings must be a non-negative safe integer.");
  }
  if (!Number.isSafeInteger(simulatedPaymentCount) || simulatedPaymentCount < 0) {
    throw new RangeError("Simulated payment count must be a non-negative safe integer.");
  }
  for (const withdrawal of withdrawalRows) {
    if (
      !Number.isSafeInteger(withdrawal.amountPaise) ||
      withdrawal.amountPaise < 0 ||
      !Number.isSafeInteger(withdrawal.count) ||
      withdrawal.count < 0
    ) {
      throw new RangeError("Withdrawal totals must be non-negative safe integers.");
    }
  }
  const withdrawals = Object.fromEntries(withdrawalRows.map(row => [
    row._id,
    { amountPaise: row.amountPaise, count: row.count },
  ]));
  const paidWithdrawalsPaise = withdrawals.PAID?.amountPaise || 0;
  const reservedWithdrawalsPaise =
    (withdrawals.REQUESTED?.amountPaise || 0) +
    (withdrawals.APPROVED?.amountPaise || 0);

  return {
    grossEarnedPaise,
    simulatedEarnedPaise,
    totalEarnedPaise: grossEarnedPaise + simulatedEarnedPaise,
    paidWithdrawalsPaise,
    reservedWithdrawalsPaise,
    availablePaise: Math.max(
      0,
      grossEarnedPaise - paidWithdrawalsPaise - reservedWithdrawalsPaise
    ),
    successfulPaymentCount,
    simulatedPaymentCount,
    pendingWithdrawalCount: withdrawals.REQUESTED?.count || 0,
    approvedWithdrawalCount: withdrawals.APPROVED?.count || 0,
  };
}

export { summarizeTutorEarnings };
