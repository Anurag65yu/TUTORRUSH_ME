import { useCallback, useEffect, useState } from 'react';
import { CheckCircle, Clock, IndianRupee, Wallet, XCircle } from 'lucide-react';
import AdminLayout from '../../layouts/AdminLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import '../../styles/earnings.css';

const filters = ['OPEN', 'REQUESTED', 'APPROVED', 'REJECTED', 'PAID'];

function formatMoney(amountPaise) {
  return `₹${(amountPaise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function PayoutRequests() {
  const [withdrawals, setWithdrawals] = useState([]);
  const [filter, setFilter] = useState('OPEN');
  const [notes, setNotes] = useState({});
  const [references, setReferences] = useState({});
  const [actingOn, setActingOn] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);

  const fetchWithdrawals = useCallback(async () => {
    const params = filter === 'OPEN' ? {} : { status: filter };
    const { data } = await api.get('/admin/withdrawals', { params });
    return data.withdrawals;
  }, [filter]);

  useEffect(() => {
    let active = true;
    fetchWithdrawals()
      .then(data => {
        if (active) {
          setWithdrawals(data);
          setError('');
        }
      })
      .catch(requestError => {
        if (active) {
          setError(errorMessage(requestError, 'Unable to load withdrawal requests.'));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [fetchWithdrawals]);

  const review = async (withdrawal, status) => {
    const adminNote = notes[withdrawal.id] || '';
    const payoutReference = references[withdrawal.id] || '';
    setActingOn(withdrawal.id);
    setError('');
    setNotice('');
    try {
      await api.post(`/admin/withdrawals/${withdrawal.id}/review`, {
        status,
        ...(adminNote.trim() ? { adminNote: adminNote.trim() } : {}),
        ...(payoutReference.trim()
          ? { payoutReference: payoutReference.trim() }
          : {}),
      });
      setNotice(
        status === 'PAID'
          ? 'Withdrawal marked paid.'
          : status === 'APPROVED'
            ? 'Withdrawal approved.'
            : 'Withdrawal rejected.'
      );
      setLoading(true);
      setWithdrawals(await fetchWithdrawals());
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to update the withdrawal.'));
    } finally {
      setLoading(false);
      setActingOn('');
    }
  };

  return (
    <AdminLayout>
      <div className="payout-admin-page">
        <div className="admin-dashboard-heading">
          <div>
            <span className="admin-eyebrow">PAYMENT OPERATIONS</span>
            <h1>Tutor withdrawals</h1>
            <p>
              Review requests and process approved transfers outside TutorRush.
              Mark a request paid only after confirming the transfer.
            </p>
          </div>
        </div>

        {error && <div className="admin-dashboard-message" role="alert">{error}</div>}
        {notice && <div className="admin-dashboard-message" role="status">{notice}</div>}

        <div className="payout-admin-filters" role="tablist" aria-label="Withdrawal status">
          {filters.map(status => (
            <button
              type="button"
              role="tab"
              aria-selected={filter === status}
              className={filter === status ? 'active' : ''}
              key={status}
              onClick={() => {
                setLoading(true);
                setFilter(status);
              }}
            >
              {status === 'OPEN' ? 'Open requests' : status}
            </button>
          ))}
        </div>

        {loading ? (
          <p role="status">Loading withdrawal requests...</p>
        ) : withdrawals.length ? (
          <div className="payout-admin-list">
            {withdrawals.map(withdrawal => (
              <article className="payout-admin-card" key={withdrawal.id}>
                <header>
                  <div>
                    <h2>{withdrawal.tutor.name}</h2>
                    <p>
                      <Clock size={15} />
                      Requested {new Date(withdrawal.createdAt).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <span className={`payout-status payout-status-${withdrawal.status.toLowerCase()}`}>
                    {withdrawal.status}
                  </span>
                </header>

                <div className="payout-admin-details">
                  <p><IndianRupee size={16} /><strong>{formatMoney(withdrawal.amountPaise)}</strong></p>
                  <p><Wallet size={16} />{withdrawal.payoutMethod} · {withdrawal.destinationLabel}</p>
                  <p>Beneficiary: <strong>{withdrawal.payoutDetails.beneficiaryName}</strong></p>
                  {withdrawal.payoutMethod === 'UPI' ? (
                    <p>UPI ID: <strong>{withdrawal.payoutDetails.upiId}</strong></p>
                  ) : (
                    <>
                      {withdrawal.payoutDetails.bankName && (
                        <p>Bank: <strong>{withdrawal.payoutDetails.bankName}</strong></p>
                      )}
                      <p>Account: <strong>{withdrawal.payoutDetails.accountNumber}</strong></p>
                      <p>IFSC: <strong>{withdrawal.payoutDetails.ifsc}</strong></p>
                    </>
                  )}
                  {withdrawal.payoutReference && (
                    <p>Transfer reference: <strong>{withdrawal.payoutReference}</strong></p>
                  )}
                </div>

                {['REQUESTED', 'APPROVED'].includes(withdrawal.status) && (
                  <div className="payout-admin-actions">
                    <label htmlFor={`withdrawal-note-${withdrawal.id}`}>
                      {withdrawal.status === 'REQUESTED'
                        ? 'Admin note (required to reject)'
                        : 'Admin note (optional)'}
                    </label>
                    <textarea
                      id={`withdrawal-note-${withdrawal.id}`}
                      value={notes[withdrawal.id] || ''}
                      maxLength={1000}
                      onChange={event => setNotes(current => ({
                        ...current,
                        [withdrawal.id]: event.target.value,
                      }))}
                    />
                    {withdrawal.status === 'APPROVED' && (
                      <>
                        <label htmlFor={`withdrawal-reference-${withdrawal.id}`}>
                          UPI transaction ID / bank UTR (required to mark paid)
                        </label>
                        <input
                          id={`withdrawal-reference-${withdrawal.id}`}
                          value={references[withdrawal.id] || ''}
                          maxLength={100}
                          onChange={event => setReferences(current => ({
                            ...current,
                            [withdrawal.id]: event.target.value,
                          }))}
                        />
                      </>
                    )}
                    <div className="payout-admin-buttons">
                      {withdrawal.status === 'REQUESTED' && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={actingOn === withdrawal.id}
                          onClick={() => review(withdrawal, 'APPROVED')}
                        >
                          <CheckCircle size={16} /> Approve
                        </button>
                      )}
                      {withdrawal.status === 'APPROVED' && (
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={actingOn === withdrawal.id}
                          onClick={() => review(withdrawal, 'PAID')}
                        >
                          <CheckCircle size={16} /> Mark paid
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-outline"
                        disabled={actingOn === withdrawal.id || !notes[withdrawal.id]?.trim()}
                        onClick={() => review(withdrawal, 'REJECTED')}
                      >
                        <XCircle size={16} /> Reject
                      </button>
                    </div>
                  </div>
                )}
                {withdrawal.adminNote && (
                  <p className="payout-admin-note">Admin note: {withdrawal.adminNote}</p>
                )}
              </article>
            ))}
          </div>
        ) : (
          <section className="admin-panel payout-admin-empty">
            <Wallet size={30} />
            <h2>No {filter === 'OPEN' ? 'open ' : ''}withdrawal requests</h2>
            <p>Requests will appear here after tutors submit them.</p>
          </section>
        )}
      </div>
    </AdminLayout>
  );
}

export default PayoutRequests;
