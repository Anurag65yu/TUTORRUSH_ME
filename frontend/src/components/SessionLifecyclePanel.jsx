import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock3, ExternalLink, Star, Video } from 'lucide-react';
import { api, errorMessage } from '../services/api.js';
import './SessionLifecyclePanel.css';

function sessionIdFromAppointment(appointment) {
  return typeof appointment.sessionId === 'object'
    ? appointment.sessionId?._id
    : appointment.sessionId;
}

function makeIdempotencyKey() {
  const bytes = new Uint8Array(16);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
}

function formatAmount(amountPaise) {
  return `₹${(amountPaise / 100).toFixed(2)}`;
}

function SessionLifecyclePanel({ appointment, role, onAppointmentChanged }) {
  const sessionId = sessionIdFromAppointment(appointment);
  const [session, setSession] = useState(null);
  const [meetingUrl, setMeetingUrl] = useState('');
  const [tutorArrived, setTutorArrived] = useState(false);
  const [elapsedNow, setElapsedNow] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [endRequestBusy, setEndRequestBusy] = useState(false);
  const [review, setReview] = useState(null);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const callbackRef = useRef(onAppointmentChanged);
  const pendingDemoAttempt = useRef(null);

  useEffect(() => {
    callbackRef.current = onAppointmentChanged;
  }, [onAppointmentChanged]);

  const refresh = useCallback(async () => {
    if (!sessionId) return;
    const [{ data: appointmentData }, { data: sessionData }] = await Promise.all([
      api.get(`/appointments/${appointment._id || appointment.id}`),
      api.get(`/sessions/${sessionId}`),
    ]);
    setSession(sessionData.session);
    if (
      sessionData.session.teachingMode === 'OFFLINE' &&
      ['ACCEPTED', 'CONFIRMED', 'IN_PROGRESS'].includes(appointmentData.appointment.status)
    ) {
      const { data: locationData } = await api.get(
        `/live-locations/${appointment._id || appointment.id}`,
      );
      setTutorArrived(Boolean(locationData.liveLocation.arrived));
    } else {
      setTutorArrived(false);
    }
    if (role === 'tutor' && sessionData.session.meetingReference) {
      setMeetingUrl(current => current || sessionData.session.meetingReference);
    }
    callbackRef.current?.({
      status: appointmentData.appointment.status,
      paymentStatus: appointmentData.appointment.paymentStatus,
      sessionId: appointmentData.appointment.sessionId,
      sessionStatus: sessionData.session.status,
    });
  }, [appointment._id, appointment.id, role, sessionId]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        await refresh();
        if (active) setError('');
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Unable to load session details.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    const interval = window.setInterval(load, 10000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [refresh]);

  useEffect(() => {
    if (session?.status !== 'IN_PROGRESS') return undefined;
    const interval = window.setInterval(() => setElapsedNow(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, [session?.status]);

  useEffect(() => {
    if (role !== 'student' || appointment.paymentStatus !== 'PAID') return undefined;
    let active = true;
    api.get(`/reviews/appointment/${appointment._id || appointment.id}`)
      .then(({ data }) => {
        if (active) setReview(data.review);
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load your tutor rating.'));
      });
    return () => { active = false; };
  }, [appointment._id, appointment.id, appointment.paymentStatus, role]);

  const runAction = async (action, path, body) => {
    setBusy(action);
    setError('');
    setNotice('');
    try {
      if (action === 'meeting') {
        await api.patch(path, body);
      } else {
        await api.post(path, body);
      }
      await refresh();
      setNotice(
        action === 'start'
          ? 'Session started. The server records the official start time.'
          : action === 'complete'
            ? 'Session ended. Final duration and amount were calculated by the server.'
            : 'Meeting link saved. TutorRush does not host or provide the video meeting.'
      );
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to update the session.'));
    } finally {
      setBusy('');
    }
  };

  const simulatePayment = async outcome => {
    const appointmentId = appointment._id || appointment.id;
    if (
      !pendingDemoAttempt.current ||
      pendingDemoAttempt.current.outcome !== outcome
    ) {
      pendingDemoAttempt.current = {
        outcome,
        idempotencyKey: makeIdempotencyKey(),
      };
    }
    setBusy(`payment-${outcome}`);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/payments/demo', {
        appointmentId,
        outcome,
        idempotencyKey: pendingDemoAttempt.current.idempotencyKey,
      });
      pendingDemoAttempt.current = null;
      setNotice(
        data.payment.status === 'SUCCESS'
          ? 'Demo payment recorded successfully. No real money was charged.'
          : 'Demo payment failure recorded. Retry using a new attempt.'
      );
      await refresh();
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to record the demo payment.'));
    } finally {
      setBusy('');
    }
  };

  const requestSessionEnd = async () => {
    setEndRequestBusy(true);
    setError('');
    setNotice('');
    try {
      await api.post(`/sessions/${session._id}/request-end`);
      await refresh();
      setNotice('Your request was sent. The session and billing continue until your tutor confirms.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to request session end.'));
    } finally {
      setEndRequestBusy(false);
    }
  };

  const respondToEndRequest = async (decision) => {
    setEndRequestBusy(true);
    setError('');
    setNotice('');
    try {
      await api.patch(`/sessions/${session._id}/request-end`, { decision });
      await refresh();
      setNotice(decision === 'CONFIRM'
        ? 'Student request confirmed. The session has ended and final billing was calculated.'
        : 'Student request declined. The session remains active and billing continues.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to respond to the student request.'));
    } finally {
      setEndRequestBusy(false);
    }
  };

  const recordMeetingOpen = async () => {
    try {
      await api.post(`/sessions/${session._id}/join`);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to record the meeting link opening.'));
    }
  };

  const submitRating = async (event) => {
    event.preventDefault();
    if (!reviewRating) return;
    setReviewBusy(true);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/reviews', {
        appointmentId: appointment._id || appointment.id,
        rating: reviewRating,
        comment: reviewComment.trim(),
      });
      setReview(data.review);
      setNotice('Thanks for rating your tutor.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to submit your rating.'));
    } finally {
      setReviewBusy(false);
    }
  };

  if (!sessionId) {
    return (
      <section className="session-lifecycle-panel" aria-live="polite">
        <p className="session-lifecycle-error">
          Session details are not available for this accepted appointment yet.
        </p>
      </section>
    );
  }
  if (loading && !session) {
    return <p className="session-lifecycle-loading">Loading session actions...</p>;
  }
  if (!session) {
    return error
      ? <p className="session-lifecycle-error" role="alert">{error}</p>
      : null;
  }

  const isTutor = role === 'tutor';
  const sessionCompleted = session.status === 'COMPLETED';
  const canStart = session.teachingMode === 'ONLINE'
    ? Boolean(session.meetingReference)
    : tutorArrived;
  const paymentStatus = appointment.paymentStatus || 'PENDING';
  const elapsedMs = session.actualStart
    ? Math.max(0, (session.actualEnd
      ? new Date(session.actualEnd).getTime()
      : elapsedNow) - new Date(session.actualStart).getTime())
    : 0;
  const elapsedMinutes = Math.floor(elapsedMs / 60000);
  const elapsedSeconds = Math.floor((elapsedMs % 60000) / 1000);
  const agreedDurationMinutes = Number(appointment.durationMinutes);
  const agreedDurationMs = Number.isSafeInteger(agreedDurationMinutes) &&
    agreedDurationMinutes > 0
    ? agreedDurationMinutes * 60_000
    : null;
  const nearingAgreedEnd = agreedDurationMs !== null &&
    elapsedMs >= Math.max(0, agreedDurationMs - 5 * 60_000);
  const agreedDurationElapsed = agreedDurationMs !== null &&
    elapsedMs >= agreedDurationMs;

  return (
    <section className="session-lifecycle-panel">
      <div className="session-lifecycle-heading">
        <Clock3 size={18} />
        <div>
          <h3>Session</h3>
          <p>
            {session.status === 'SCHEDULED'
              ? 'Scheduled. Session start and end times are recorded by the server.'
              : session.status === 'IN_PROGRESS'
                ? 'In progress. The displayed timer is informational; billing uses server timestamps.'
                : session.status === 'CANCELLED'
                  ? 'This session was cancelled.'
                  : `Ended ${session.actualEnd ? new Date(session.actualEnd).toLocaleString() : ''}`}
          </p>
        </div>
      </div>

      <div className="session-lifecycle-times">
        <p>
          Scheduled: {new Date(session.scheduledStart).toLocaleString()} –{' '}
          {new Date(session.scheduledEnd).toLocaleString()}
        </p>
        {session.actualStart && (
          <p>
            Started: {new Date(session.actualStart).toLocaleString()}
            {session.startedBy?.name
              ? ` by ${session.startedBy.name} (${session.startedByRole?.toLowerCase()})`
              : ''}
          </p>
        )}
        {session.actualEnd && (
          <p>
            Ended: {new Date(session.actualEnd).toLocaleString()}
            {session.endedBy?.name
              ? ` by ${session.endedBy.name} (${session.endedByRole?.toLowerCase()})`
              : ''}
          </p>
        )}
      </div>

      {error && <p className="session-lifecycle-error" role="alert">{error}</p>}
      {notice && <p className="session-lifecycle-notice" role="status">{notice}</p>}

      {session.teachingMode === 'ONLINE' &&
        ['SCHEDULED', 'IN_PROGRESS'].includes(session.status) && (
        <div className="session-meeting">
          <p>
            <Video size={16} />
            Online meeting link. TutorRush does not host video calls; use a meeting
            service you are authorized to use.
          </p>
          {isTutor && session.status === 'SCHEDULED' && (
            <form
              onSubmit={event => {
                event.preventDefault();
                runAction('meeting', `/sessions/${session._id}/meeting`, {
                  meetingReference: meetingUrl,
                });
              }}
            >
              <label htmlFor={`meeting-link-${session._id}`}>
                {session.meetingProvider ? 'Update meeting URL' : 'Add meeting URL'}
              </label>
              <input
                id={`meeting-link-${session._id}`}
                type="url"
                value={meetingUrl}
                onChange={event => setMeetingUrl(event.target.value)}
                placeholder="https://your-meeting-provider.example/..."
                maxLength={2000}
                required
              />
              <button type="submit" disabled={Boolean(busy)}>
                {busy === 'meeting' ? 'Saving...' : 'Save meeting link'}
              </button>
            </form>
          )}
          {session.meetingReference && (
            <a
              className="session-meeting-link"
              href={session.meetingReference}
              target="_blank"
              rel="noreferrer"
              onClick={recordMeetingOpen}
            >
              <ExternalLink size={15} />
              Join meeting
            </a>
          )}
          {!isTutor && !session.meetingReference && (
            <p className="session-lifecycle-muted">
              The tutor’s link will appear when the session is ready to join.
            </p>
          )}
        </div>
      )}

      {session.status === 'SCHEDULED' && canStart && (
        <button
          type="button"
          className="session-lifecycle-primary"
          onClick={() => runAction('start', `/sessions/${session._id}/start`)}
          disabled={Boolean(busy)}
        >
          {busy === 'start' ? 'Starting session...' : 'Start session'}
        </button>
      )}
      {session.status === 'SCHEDULED' &&
        !canStart &&
        session.teachingMode === 'ONLINE' &&
        isTutor && (
          <p className="session-lifecycle-muted">
            Add and save a valid meeting link before starting this online session.
          </p>
        )}
      {session.status === 'SCHEDULED' &&
        !canStart &&
        session.teachingMode === 'ONLINE' &&
        !isTutor && (
          <p className="session-lifecycle-muted">
            The session can start after the tutor adds the meeting link.
          </p>
        )}
      {session.status === 'SCHEDULED' &&
        session.teachingMode === 'OFFLINE' &&
        !tutorArrived && (
          <p className="session-lifecycle-muted">
            After both participants consent, start travel and mark arrival before starting the session.
          </p>
        )}

      {session.status === 'IN_PROGRESS' && (
        <div className="session-live-state">
          {agreedDurationMinutes > 0 && (
            <p>
              Agreed duration: {agreedDurationMinutes} minutes. The session will
              not end automatically when this time elapses.
            </p>
          )}
          <p role="timer">
            <Clock3 size={16} />
            Elapsed: {elapsedMinutes}:{String(elapsedSeconds).padStart(2, '0')}
          </p>
          {nearingAgreedEnd && (
            <p className="session-lifecycle-muted" role="status">
              {agreedDurationElapsed
                ? 'The agreed duration has elapsed. Either participant can end the session; billing uses the actual server-recorded duration.'
                : 'The session is within five minutes of its agreed duration. Either participant can end it, or you can ask the tutor to confirm your end request.'}
            </p>
          )}
          {isTutor && session.studentEndRequestStatus === 'PENDING' ? (
            <div className="session-end-request" role="alert">
              <strong>Student requested to end this session</strong>
              <p>Confirm to stop the session and calculate its final charge. Until you confirm, billing continues.</p>
              <div>
                <button
                  type="button"
                  className="session-lifecycle-primary"
                  onClick={() => respondToEndRequest('CONFIRM')}
                  disabled={Boolean(busy) || endRequestBusy}
                >
                  {endRequestBusy ? 'Updating...' : 'Confirm and end session'}
                </button>
                <button
                  type="button"
                  className="session-end-request-decline"
                  onClick={() => respondToEndRequest('DECLINE')}
                  disabled={Boolean(busy) || endRequestBusy}
                >
                  Decline request
                </button>
              </div>
            </div>
          ) : isTutor ? (
            <button
              type="button"
              className="session-lifecycle-primary"
              onClick={() => runAction('complete', `/sessions/${session._id}/complete`)}
              disabled={Boolean(busy)}
            >
              {busy === 'complete' ? 'Ending session...' : 'End session'}
            </button>
          ) : (
            <div className="session-student-end-request">
              <button
                type="button"
                className="session-lifecycle-primary"
                onClick={() => {
                  if (window.confirm('End this session now? The server will record the end time and calculate the final amount.')) {
                    runAction('complete', `/sessions/${session._id}/complete`);
                  }
                }}
                disabled={Boolean(busy)}
              >
                {busy === 'complete' ? 'Ending session...' : 'End session now'}
              </button>
              {session.studentEndRequestStatus === 'PENDING' ? (
                <p className="session-lifecycle-notice" role="status">
                  Your end request is waiting for tutor confirmation. Billing continues until it is confirmed.
                </p>
              ) : (
                <>
                  {session.studentEndRequestStatus === 'DECLINED' && (
                    <p className="session-lifecycle-muted" role="status">
                      Your previous request was declined. The session is still in progress.
                    </p>
                  )}
                  <button
                    type="button"
                    className="session-lifecycle-primary"
                    onClick={requestSessionEnd}
                    disabled={Boolean(busy) || endRequestBusy}
                  >
                    {endRequestBusy ? 'Sending request...' : 'Ask tutor to confirm the end'}
                  </button>
                  <p className="session-lifecycle-muted">
                    The session continues, and billing continues, until your tutor confirms.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {sessionCompleted && (
        <div className="session-final-payment">
          <p>
            Final duration: {((session.billableDurationMs || 0) / 60000).toFixed(2)} minutes
          </p>
          <strong>Final amount: {formatAmount(session.finalAmountPaise || 0)}</strong>
          <p>
            Student payment status: <b>{paymentStatus}</b>
          </p>
          {paymentStatus === 'PAID' ? (
            <>
              <p className="session-lifecycle-notice">
                <CheckCircle2 size={16} /> Payment recorded.
              </p>
              {role === 'student' && (
                review ? (
                  <div className="session-rating-submitted" role="status">
                    <span>You rated your tutor</span>
                    <strong>{review.rating}/5</strong>
                    <span className="session-rating-stars" aria-label={`${review.rating} out of 5 stars`}>
                      {'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}
                    </span>
                  </div>
                ) : (
                  <form className="session-rating-form" onSubmit={submitRating}>
                    <label>Rate your tutor</label>
                    <div className="session-rating-options" role="group" aria-label="Rate tutor from 1 to 5 stars">
                      {[1, 2, 3, 4, 5].map((rating) => (
                        <button
                          key={rating}
                          type="button"
                          className={rating <= reviewRating ? 'selected' : ''}
                          onClick={() => setReviewRating(rating)}
                          aria-label={`${rating} out of 5 stars`}
                          aria-pressed={reviewRating === rating}
                        >
                          <Star size={20} fill={rating <= reviewRating ? 'currentColor' : 'none'} />
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={reviewComment}
                      onChange={(event) => setReviewComment(event.target.value)}
                      placeholder="Add a short note (optional)"
                      maxLength={300}
                      aria-label="Optional review comment"
                    />
                    <button type="submit" disabled={!reviewRating || reviewBusy}>
                      {reviewBusy ? 'Submitting...' : 'Submit rating'}
                    </button>
                  </form>
                )
              )}
            </>
          ) : role === 'student' && ['PENDING', 'FAILED'].includes(paymentStatus) ? (
            <div className="session-demo-payment">
              <p>
                <b>DEMO PAYMENT — NO REAL MONEY</b>
                <br />
                Choose a simulated result below. This does not charge a card or transfer money.
              </p>
              <button
                type="button"
                onClick={() => simulatePayment('SUCCESS')}
                disabled={Boolean(busy)}
              >
                {busy === 'payment-SUCCESS' ? 'Recording...' : 'Simulate successful demo payment'}
              </button>
              <button
                type="button"
                className="session-demo-failure"
                onClick={() => simulatePayment('FAILURE')}
                disabled={Boolean(busy)}
              >
                {busy === 'payment-FAILURE' ? 'Recording...' : 'Simulate failed demo payment'}
              </button>
            </div>
          ) : (
            <p className="session-lifecycle-muted">
              Payment is due from the student. The status above refreshes automatically.
            </p>
          )}
        </div>
      )}

      {session.activity?.length > 0 && (
        <details className="session-activity">
          <summary>Session activity</summary>
          <ol>
            {session.activity.map((activity, index) => (
              <li key={`${activity.type}-${activity.occurredAt}-${index}`}>
                <span>
                  {activity.type === 'SESSION_STARTED'
                    ? 'Session started'
                    : activity.type === 'MEETING_LINK_OPENED'
                      ? 'Meeting link opened'
                      : activity.type === 'SESSION_END_REQUESTED'
                        ? 'Student requested to end the session'
                        : activity.type === 'SESSION_END_REQUEST_DECLINED'
                          ? 'Tutor declined the end request'
                          : 'Session ended'}
                  {activity.actorId?.name
                    ? ` by ${activity.actorId.name} (${activity.actorRole?.toLowerCase()})`
                    : ''}
                </span>
                <time dateTime={activity.occurredAt}>
                  {new Date(activity.occurredAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ol>
          {session.activity.some(activity => activity.type === 'MEETING_LINK_OPENED') && (
            <p className="session-lifecycle-muted">
              Meeting link opens are tracked; actual attendance is not available from external meeting providers.
            </p>
          )}
        </details>
      )}
    </section>
  );
}

export default SessionLifecyclePanel;
