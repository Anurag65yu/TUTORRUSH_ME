import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertTriangle, ChevronLeft, ChevronRight, Clock3, X } from 'lucide-react';
import AdminLayout from '../../layouts/AdminLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import './SessionMonitoring.css';

const PAGE_SIZE = 20;

function participantName(profile, fallback) {
  return profile?.userId?.name || fallback;
}

function sessionTopic(session) {
  const requirement = session.appointmentId?.requirementId;
  return requirement?.topicId?.name ||
    requirement?.customTopic ||
    requirement?.subjectId?.name ||
    'Learning session';
}

function formatDuration(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function recordedDuration(session, now) {
  if (Number.isFinite(session.billableDurationMs)) {
    return formatDuration(session.billableDurationMs);
  }
  if (session.status === 'IN_PROGRESS' && session.actualStart) {
    return formatDuration(now - new Date(session.actualStart).getTime());
  }
  return '—';
}

function actorName(actor) {
  return typeof actor === 'object' ? actor?.name : '';
}

function activityLabel(type) {
  return ({
    SESSION_STARTED: 'Session started',
    MEETING_LINK_OPENED: 'Meeting link opened',
    SESSION_END_REQUESTED: 'Student requested to end',
    SESSION_END_REQUEST_DECLINED: 'Tutor declined end request',
    SESSION_ENDED: 'Session ended',
  })[type] || type;
}

function SessionMonitoring() {
  const [sessions, setSessions] = useState([]);
  const [liveSessions, setLiveSessions] = useState([]);
  const [stats, setStats] = useState({ live: 0, completed: 0, scheduled: 0, cancelled: 0 });
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [livePage, setLivePage] = useState(1);
  const [total, setTotal] = useState(0);
  const [liveTotal, setLiveTotal] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [selectedSession, setSelectedSession] = useState(null);
  const [now, setNow] = useState(0);
  const [error, setError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadSessions = useCallback(async () => {
    const sharedParams = {
      ...(search.trim() ? { q: search.trim() } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    };
    const [historyResponse, liveResponse] = await Promise.all([
      api.get('/admin/sessions', {
        params: {
          ...sharedParams,
          excludeLive: true,
          ...(status ? { status } : {}),
          page,
          limit: PAGE_SIZE,
        },
      }),
      api.get('/admin/sessions', {
        params: { ...sharedParams, status: 'IN_PROGRESS', page: livePage, limit: PAGE_SIZE },
      }),
    ]);
    setSessions(historyResponse.data.sessions);
    setLiveSessions(liveResponse.data.sessions);
    setStats(historyResponse.data.stats);
    setTotal(historyResponse.data.total);
    setLiveTotal(liveResponse.data.total);
    setError('');
  }, [from, livePage, page, search, status, to]);

  const openSessionDetails = sessionId => {
    setSelectedSession(null);
    setDetailError('');
    setSelectedId(sessionId);
  };

  useEffect(() => {
    let active = true;
    const initialLoad = window.setTimeout(() => {
      loadSessions()
        .catch(requestError => {
          if (active) setError(errorMessage(requestError, 'Unable to load sessions.'));
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    const refresh = window.setInterval(() => {
      loadSessions().catch(requestError => {
        if (active) setError(errorMessage(requestError, 'Unable to refresh sessions.'));
      });
    }, 15000);
    return () => {
      active = false;
      window.clearTimeout(initialLoad);
      window.clearInterval(refresh);
    };
  }, [loadSessions]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!selectedId) return undefined;
    let active = true;
    api.get(`/admin/sessions/${selectedId}`)
      .then(({ data }) => {
        if (active) setSelectedSession(data.session);
      })
      .catch(requestError => {
        if (active) {
          setDetailError(errorMessage(requestError, 'Unable to load session details.'));
        }
      });
    return () => { active = false; };
  }, [selectedId]);

  const updateFilter = setter => event => {
    setter(event.target.value);
    setPage(1);
    setLivePage(1);
  };

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const livePages = Math.max(1, Math.ceil(liveTotal / PAGE_SIZE));
  const renderLiveSession = session => {
    const isOverdue = session.scheduledEnd &&
      now > new Date(session.scheduledEnd).getTime();
    return (
      <article className="session-monitor-live-card" key={session._id}>
        <div className="session-monitor-card-heading">
          <div>
            <span className="session-monitor-live-label"><span /> LIVE</span>
            <h3>{sessionTopic(session)}</h3>
          </div>
          <button type="button" onClick={() => openSessionDetails(session._id)}>
            View details
          </button>
        </div>
        <p>
          {participantName(session.studentId, 'Student')} <span>with</span>{' '}
          {participantName(session.tutorId, 'Tutor')}
        </p>
        <div className="session-monitor-live-metrics">
          <span><Clock3 size={15} /> {recordedDuration(session, now)}</span>
          {isOverdue && (
            <span className="session-monitor-overdue">
              <AlertTriangle size={15} />
              Past scheduled end by {formatDuration(now - new Date(session.scheduledEnd).getTime())}
            </span>
          )}
        </div>
        <small>Started {session.actualStart ? new Date(session.actualStart).toLocaleString() : '—'}</small>
      </article>
    );
  };

  return (
    <AdminLayout>
      <div className="session-monitor-page">
        <div className="admin-dashboard-heading">
          <div>
            <span className="admin-eyebrow">SESSION OPERATIONS</span>
            <h1>Session Monitoring</h1>
            <p>Review live sessions, participants, timing, and session activity history.</p>
          </div>
          <div className="admin-dashboard-date">
            <Activity size={17} />
            <span>Auto-refreshes every 15 seconds</span>
          </div>
        </div>

        {error && <div className="admin-dashboard-message" role="alert">{error}</div>}

        <div className="session-monitor-stats">
          <div><span>Live now</span><strong>{stats.live}</strong></div>
          <div><span>Completed</span><strong>{stats.completed}</strong></div>
          <div><span>Upcoming</span><strong>{stats.scheduled}</strong></div>
          <div><span>Cancelled</span><strong>{stats.cancelled}</strong></div>
        </div>

        <section className="admin-panel session-monitor-section">
          <div className="admin-panel-heading">
            <div>
              <h2>Live sessions</h2>
              <p>Elapsed time updates continuously. Sessions past their scheduled end are flagged for review.</p>
            </div>
            <span className="session-monitor-count">{liveTotal} active</span>
          </div>
          {liveSessions.length ? (
            <div className="session-monitor-live-list">
              {liveSessions.map(renderLiveSession)}
            </div>
          ) : (
            <p className="session-monitor-empty">No live sessions match the selected filters.</p>
          )}
          {liveTotal > 0 && (
            <div className="session-monitor-pagination">
              <span>{`Page ${livePage} of ${livePages} · ${liveTotal} live sessions`}</span>
              <div>
                <button
                  type="button"
                  onClick={() => setLivePage(current => Math.max(1, current - 1))}
                  disabled={livePage <= 1}
                  aria-label="Previous live sessions"
                >
                  <ChevronLeft size={17} />
                </button>
                <button
                  type="button"
                  onClick={() => setLivePage(current => Math.min(livePages, current + 1))}
                  disabled={livePage >= livePages}
                  aria-label="Next live sessions"
                >
                  <ChevronRight size={17} />
                </button>
              </div>
            </div>
          )}
        </section>

        <section className="admin-panel session-monitor-section">
          <div className="admin-panel-heading">
            <div>
              <h2>Session history</h2>
              <p>Search scheduled, completed, and cancelled sessions. Live sessions are listed above.</p>
            </div>
          </div>
          <div className="session-monitor-filters">
            <label>
              Search
              <input
                type="search"
                value={search}
                onChange={updateFilter(setSearch)}
                placeholder="Participant, topic, or session ID"
              />
            </label>
            <label>
              From
              <input type="date" value={from} onChange={updateFilter(setFrom)} />
            </label>
            <label>
              To
              <input type="date" value={to} onChange={updateFilter(setTo)} />
            </label>
            <label>
              Status
              <select value={status} onChange={updateFilter(setStatus)}>
                <option value="">All history</option>
                <option value="SCHEDULED">Upcoming</option>
                <option value="COMPLETED">Completed</option>
                <option value="CANCELLED">Cancelled</option>
              </select>
            </label>
          </div>

          {loading ? (
            <p role="status">Loading session history...</p>
          ) : sessions.length ? (
            <div className="session-monitor-table-wrap">
              <table className="session-monitor-table">
                <thead>
                  <tr>
                    <th>Topic</th>
                    <th>Student</th>
                    <th>Tutor</th>
                    <th>Started</th>
                    <th>Ended</th>
                    <th>Duration</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {sessions.map(session => (
                    <tr key={session._id}>
                      <td>{sessionTopic(session)}</td>
                      <td>{participantName(session.studentId, 'Student')}</td>
                      <td>{participantName(session.tutorId, 'Tutor')}</td>
                      <td>{session.actualStart ? new Date(session.actualStart).toLocaleString() : '—'}</td>
                      <td>{session.actualEnd ? new Date(session.actualEnd).toLocaleString() : '—'}</td>
                      <td>{recordedDuration(session, now)}</td>
                      <td><span className={`session-monitor-status ${session.status.toLowerCase()}`}>{session.status}</span></td>
                      <td>
                        <button
                          type="button"
                          className="session-monitor-detail-button"
                          onClick={() => openSessionDetails(session._id)}
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="session-monitor-empty">No sessions match these filters.</p>
          )}

          <div className="session-monitor-pagination">
            <span>{total ? `Page ${page} of ${pages} · ${total} sessions` : 'No sessions'}</span>
            <div>
              <button
                type="button"
                onClick={() => setPage(current => Math.max(1, current - 1))}
                disabled={page <= 1 || loading}
                aria-label="Previous page"
              >
                <ChevronLeft size={17} />
              </button>
              <button
                type="button"
                onClick={() => setPage(current => Math.min(pages, current + 1))}
                disabled={page >= pages || loading}
                aria-label="Next page"
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
        </section>

        {selectedId && (
          <div className="session-monitor-detail-backdrop" role="presentation" onClick={() => setSelectedId('')}>
            <section
              className="session-monitor-detail"
              role="dialog"
              aria-modal="true"
              aria-labelledby="session-detail-title"
              onClick={event => event.stopPropagation()}
            >
              <header>
                <div>
                  <span className="admin-eyebrow">SESSION DETAILS</span>
                  <h2 id="session-detail-title">{selectedSession ? sessionTopic(selectedSession) : 'Loading session...'}</h2>
                </div>
                <button type="button" aria-label="Close session details" onClick={() => setSelectedId('')}>
                  <X size={20} />
                </button>
              </header>
              {detailError && <p className="session-monitor-warning" role="alert">{detailError}</p>}
              {selectedSession && (
                <>
                  <div className="session-monitor-detail-grid">
                    <p><span>Status</span><strong>{selectedSession.status}</strong></p>
                    <p><span>Student</span><strong>{participantName(selectedSession.studentId, 'Student')}</strong></p>
                    <p><span>Tutor</span><strong>{participantName(selectedSession.tutorId, 'Tutor')}</strong></p>
                    <p><span>Session ID</span><strong>{selectedSession._id}</strong></p>
                    <p><span>Scheduled start</span><strong>{new Date(selectedSession.scheduledStart).toLocaleString()}</strong></p>
                    <p><span>Scheduled end</span><strong>{new Date(selectedSession.scheduledEnd).toLocaleString()}</strong></p>
                    <p><span>Actual start</span><strong>{selectedSession.actualStart ? new Date(selectedSession.actualStart).toLocaleString() : 'Not started'}</strong></p>
                    <p><span>Started by</span><strong>{actorName(selectedSession.startedBy) || selectedSession.startedByRole || '—'}</strong></p>
                    <p><span>Actual end</span><strong>{selectedSession.actualEnd ? new Date(selectedSession.actualEnd).toLocaleString() : 'Not ended'}</strong></p>
                    <p><span>Ended by</span><strong>{actorName(selectedSession.endedBy) || selectedSession.endedByRole || '—'}</strong></p>
                    <p><span>Duration</span><strong>{recordedDuration(selectedSession, now)}</strong></p>
                    <p><span>Mode</span><strong>{selectedSession.teachingMode}</strong></p>
                  </div>
                  <h3>Activity timeline</h3>
                  {selectedSession.activity?.length ? (
                    <ol className="session-monitor-timeline">
                      {selectedSession.activity.map((activity, index) => (
                        <li key={`${activity.type}-${activity.occurredAt}-${index}`}>
                          <span>{activityLabel(activity.type)}</span>
                          <strong>
                            {actorName(activity.actorId) || activity.actorRole}
                            {activity.actorRole ? ` (${activity.actorRole.toLowerCase()})` : ''}
                          </strong>
                          <time dateTime={activity.occurredAt}>
                            {new Date(activity.occurredAt).toLocaleString()}
                          </time>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="session-monitor-empty">No session activity has been recorded.</p>
                  )}
                  {selectedSession.activity?.some(activity => activity.type === 'MEETING_LINK_OPENED') && (
                    <p className="session-monitor-warning">
                      Meeting link opens are tracked; actual attendance is not available from external meeting providers.
                    </p>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}

export default SessionMonitoring;
