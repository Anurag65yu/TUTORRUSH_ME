import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, IndianRupee, Save, Wallet } from 'lucide-react';
import TutorLayout from '../../layouts/TutorLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import '../../styles/earnings.css';

function Pricing() {
  const [hourlyRate, setHourlyRate] = useState('');
  const [profileExists, setProfileExists] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [earnings, setEarnings] = useState(null);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [payoutMethod, setPayoutMethod] = useState('UPI');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [bankName, setBankName] = useState('');
  const [requestingWithdrawal, setRequestingWithdrawal] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/tutors/profile'),
      api.get('/tutors/earnings', { params: { limit: 100 } }),
    ])
      .then(([{ data }, earningsResponse]) => {
        if (!active) return;
        const profile = data.profile;
        setProfileExists(Boolean(profile));
        setHourlyRate(profile?.pricing?.hourlyRatePaise
          ? String(profile.pricing.hourlyRatePaise / 100)
          : '');
        setEarnings(earningsResponse.data);
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load your pricing.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const amount = Number(hourlyRate);
    if (!Number.isSafeInteger(amount) || amount < 1) {
      setError('Enter a whole-number hourly rate greater than zero.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await api.put('/tutors/profile', {
        pricing: { hourlyRatePaise: amount * 100, currency: 'INR' },
      });
      setNotice('Your hourly rate has been saved.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to save your hourly rate.'));
    } finally {
      setSaving(false);
    }
  };

  const handleWithdrawal = async event => {
    event.preventDefault();
    const amount = Number(withdrawAmount);
    const amountPaise = Math.round(amount * 100);
    if (
      !Number.isFinite(amount) ||
      !Number.isSafeInteger(amountPaise) ||
      amountPaise < 1 ||
      Math.abs(amount * 100 - amountPaise) > 1e-7
    ) {
      setError('Enter a valid withdrawal amount with up to two decimal places.');
      return;
    }

    setRequestingWithdrawal(true);
    setError('');
    setNotice('');
    try {
      const payoutDetails = payoutMethod === 'UPI'
        ? { beneficiaryName, upiId }
        : { beneficiaryName, accountNumber, ifsc, bankName };
      await api.post('/tutors/withdrawals', {
        amountPaise,
        payoutMethod,
        payoutDetails,
      });
      const { data } = await api.get('/tutors/earnings', {
        params: { limit: 100 },
      });
      setEarnings(data);
      setWithdrawAmount('');
      setUpiId('');
      setAccountNumber('');
      setIfsc('');
      setBankName('');
      setNotice('Withdrawal request sent to the admin for review.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to request a withdrawal.'));
    } finally {
      setRequestingWithdrawal(false);
    }
  };

  const formatMoney = amountPaise =>
    `₹${(amountPaise / 100).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <TutorLayout>
      <div className="pricing-page">
        <div className="pricing-header">
          <span className="pricing-eyebrow"><IndianRupee size={17} /> EARNINGS SETTINGS</span>
          <h1>My Pricing</h1>
          <p>Set the hourly rate students will see for your tutoring sessions.</p>
        </div>

        {loading && <div role="status">Loading your pricing...</div>}
        {error && <div className="pricing-notice" role="alert">{error}</div>}
        {notice && <div className="pricing-notice" role="status"><CheckCircle size={19} />{notice}</div>}

        {!loading && !profileExists ? (
          <section className="pricing-info">
            <p>Complete your tutor profile before setting a rate.</p>
            <Link to="/tutor/profile" className="btn btn-primary">Complete tutor profile</Link>
          </section>
        ) : (
          <form onSubmit={handleSubmit}>
            <section className="pricing-section">
              <div className="pricing-section-heading">
                <div>
                  <h2>Standard hourly rate</h2>
                  <p>This rate is stored in INR and used to calculate appointment prices.</p>
                </div>
              </div>
              <div className="pricing-mode-card">
                <label htmlFor="hourly-rate">Price per hour (₹)</label>
                <div className="pricing-input-wrapper">
                  <IndianRupee size={18} />
                  <input
                    id="hourly-rate"
                    type="number"
                    min="1"
                    step="1"
                    value={hourlyRate}
                    onChange={(event) => setHourlyRate(event.target.value)}
                    required
                  />
                </div>
              </div>
            </section>

            <section className="pricing-preview">
              <div>
                <span className="pricing-preview-label">YOUR STANDARD RATE</span>
                <h2>₹{Number(hourlyRate || 0).toLocaleString('en-IN')}</h2>
                <p>per hour</p>
              </div>
            </section>

            <div className="pricing-footer">
              <p>The saved rate is used for all teaching modes on your profile.</p>
              <button type="submit" className="btn btn-primary pricing-save-btn" disabled={saving}>
                <Save size={18} />
                {saving ? 'Saving...' : 'Save Pricing'}
              </button>
            </div>
          </form>
        )}
        {profileExists && (
          <section className="tutor-earnings">
            <div className="pricing-section-heading">
              <div>
                <h2><Wallet size={20} /> Earnings & withdrawals</h2>
                <p>
                  Successful Razorpay and simulated demo payments are shown.
                  Simulated payments are for testing only and are excluded from
                  the real-money withdrawal balance. Transfers are reviewed and
                  paid manually by an administrator.
                </p>
              </div>
            </div>
            {!earnings ? (
              <p role="status">Loading earnings...</p>
            ) : (
              <>
                <div className="tutor-earnings-summary">
                  <div><span>Real earnings</span><strong>{formatMoney(earnings.totals.grossEarnedPaise)}</strong></div>
                  <div><span>Simulated (testing)</span><strong>{formatMoney(earnings.totals.simulatedEarnedPaise)}</strong></div>
                  <div><span>Combined total</span><strong>{formatMoney(earnings.totals.totalEarnedPaise)}</strong></div>
                  <div><span>Withdrawn</span><strong>{formatMoney(earnings.totals.paidWithdrawalsPaise)}</strong></div>
                  <div><span>Pending requests</span><strong>{formatMoney(earnings.totals.reservedWithdrawalsPaise)}</strong></div>
                  <div><span>Available (real only)</span><strong>{formatMoney(earnings.totals.availablePaise)}</strong></div>
                </div>

                <form className="tutor-withdrawal-form" onSubmit={handleWithdrawal}>
                  <h3>Request a withdrawal</h3>
                  <label htmlFor="withdraw-amount">Amount (₹)</label>
                  <input
                    id="withdraw-amount"
                    type="number"
                    min="0.01"
                    max={(earnings.totals.availablePaise / 100).toFixed(2)}
                    step="0.01"
                    value={withdrawAmount}
                    onChange={event => setWithdrawAmount(event.target.value)}
                    required
                  />
                  <label htmlFor="payout-method">Payment method</label>
                  <select
                    id="payout-method"
                    value={payoutMethod}
                    onChange={event => setPayoutMethod(event.target.value)}
                  >
                    <option value="UPI">UPI</option>
                    <option value="BANK">Bank account</option>
                  </select>
                  <label htmlFor="beneficiary-name">Beneficiary name</label>
                  <input
                    id="beneficiary-name"
                    value={beneficiaryName}
                    onChange={event => setBeneficiaryName(event.target.value)}
                    maxLength={120}
                    autoComplete="name"
                    required
                  />
                  {payoutMethod === 'UPI' ? (
                    <>
                      <label htmlFor="upi-id">UPI ID</label>
                      <input
                        id="upi-id"
                        value={upiId}
                        onChange={event => setUpiId(event.target.value)}
                        placeholder="name@bank"
                        maxLength={201}
                        autoComplete="off"
                        required
                      />
                    </>
                  ) : (
                    <>
                      <label htmlFor="bank-name">Bank name (optional)</label>
                      <input
                        id="bank-name"
                        value={bankName}
                        onChange={event => setBankName(event.target.value)}
                        maxLength={120}
                        autoComplete="off"
                      />
                      <label htmlFor="account-number">Account number</label>
                      <input
                        id="account-number"
                        inputMode="numeric"
                        value={accountNumber}
                        onChange={event => setAccountNumber(event.target.value)}
                        maxLength={34}
                        autoComplete="off"
                        required
                      />
                      <label htmlFor="ifsc">IFSC code</label>
                      <input
                        id="ifsc"
                        value={ifsc}
                        onChange={event => setIfsc(event.target.value.toUpperCase())}
                        minLength={11}
                        maxLength={11}
                        autoComplete="off"
                        required
                      />
                    </>
                  )}
                  <p>
                    Payout details are encrypted and visible only to authorized
                    administrators for processing this request. A request reserves
                    the amount until it is paid or rejected.
                  </p>
                  <button
                    className="btn btn-primary"
                    type="submit"
                    disabled={requestingWithdrawal || earnings.totals.availablePaise < 1}
                  >
                    {requestingWithdrawal ? 'Sending request...' : 'Request withdrawal'}
                  </button>
                </form>

                <div className="tutor-earnings-history">
                  <h3>Payment transactions</h3>
                  {earnings.transactions.length ? (
                    <div className="tutor-earnings-table-wrap">
                      <table>
                        <thead><tr><th>Date</th><th>Transaction</th><th>Appointment</th><th>Amount</th></tr></thead>
                        <tbody>{earnings.transactions.map(transaction => (
                          <tr key={transaction.id}>
                            <td>{new Date(transaction.paidAt).toLocaleString('en-IN')}</td>
                            <td>{transaction.provider === 'DEMO'
                              ? 'Simulated demo payment'
                              : transaction.providerPaymentId || 'Razorpay payment'}</td>
                            <td>{String(transaction.appointmentId).slice(-8).toUpperCase()}</td>
                            <td>{formatMoney(transaction.amountPaise)}</td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  ) : <p>No successful payment transactions yet.</p>}

                  <h3>Withdrawal requests</h3>
                  {earnings.withdrawals.length ? (
                    <div className="tutor-earnings-table-wrap">
                      <table>
                        <thead><tr><th>Date</th><th>Destination</th><th>Amount</th><th>Status</th><th>Admin note / transfer reference</th></tr></thead>
                        <tbody>{earnings.withdrawals.map(withdrawal => (
                          <tr key={withdrawal.id}>
                            <td>{new Date(withdrawal.createdAt).toLocaleString('en-IN')}</td>
                            <td>{withdrawal.payoutMethod} · {withdrawal.destinationLabel}</td>
                            <td>{formatMoney(withdrawal.amountPaise)}</td>
                            <td>{withdrawal.status}</td>
                            <td>
                              {[withdrawal.adminNote, withdrawal.payoutReference
                                ? `Transfer: ${withdrawal.payoutReference}`
                                : '']
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </td>
                          </tr>
                        ))}</tbody>
                      </table>
                    </div>
                  ) : <p>No withdrawal requests yet.</p>}
                </div>
              </>
            )}
          </section>
        )}
      </div>
    </TutorLayout>
  );
}

export default Pricing;
