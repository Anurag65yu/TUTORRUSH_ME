import { lazy, Suspense, useEffect, useState } from 'react';
import {
  CalendarDays,
  Clock,
  MapPin,
  Video,
  CheckCircle,
  XCircle,
  UserRound,
  IndianRupee,
  BookOpen
} from 'lucide-react';
import TutorLayout from '../../layouts/TutorLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import { getCurrentLocationFix } from '../../services/location.js';

const LiveLocationPanel = lazy(() => import('../../components/LiveLocationPanel.jsx'));
const SessionLifecyclePanel = lazy(() => import('../../components/SessionLifecyclePanel.jsx'));

function appointmentDisplayStatus(appointment) {
  if (appointment.status === 'PENDING') return 'Pending';
  if (appointment.status === 'REJECTED') return 'Rejected';
  if (appointment.status === 'CANCELLED') return 'Cancelled';
  if (appointment.status === 'IN_PROGRESS') return 'In progress';
  if (appointment.status === 'SESSION_COMPLETED') return 'Payment due';
  if (appointment.status === 'COMPLETED' && appointment.paymentStatus !== 'PAID') return 'Payment due';
  if (appointment.status === 'COMPLETED') return 'Completed';
  return 'Accepted';
}

function AppointmentRequests() {
  const [requests, setRequests] = useState([]);
  const [activeFilter, setActiveFilter] = useState('All');
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [actingOn, setActingOn] = useState('');

  useEffect(() => {
    let active = true;
    const loadAppointments = async () => {
      try {
        const { data } = await api.get('/appointments', { params: { limit: 100 } });
        if (!active) return;
        setRequests(data.appointments.map((appointment) => {
          const start = new Date(appointment.scheduledStart);
          const requirement = appointment.requirementId || {};
          const status = appointmentDisplayStatus(appointment);
          const student = appointment.studentId?.userId?.name || 'Student';
          return {
            id: appointment._id,
            student,
            initials: student.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase(),
            subject: requirement.subjectId?.name || 'Learning request',
            topic: requirement.customTopic || requirement.description || 'Topic not specified',
            difficulty: requirement.difficulty
              ? requirement.difficulty.charAt(0) + requirement.difficulty.slice(1).toLowerCase()
              : 'Not specified',
            mode: appointment.teachingMode === 'ONLINE' ? 'Online' : 'Offline',
            rawStatus: appointment.status,
            paymentStatus: appointment.paymentStatus,
            sessionId: appointment.sessionId,
            scheduledEnd: appointment.scheduledEnd,
            canCancel: ['PENDING', 'ACCEPTED', 'CONFIRMED'].includes(appointment.status) &&
              (!appointment.sessionId || appointment.sessionId.status === 'SCHEDULED'),
            date: start.toISOString().slice(0, 10),
            time: start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
            duration: appointment.durationMinutes,
            durationMinutes: appointment.durationMinutes,
            amount: Math.round(appointment.amountPaise / 100),
            location: appointment.location?.city || '',
            locationCoordinates: appointment.location?.coordinates?.coordinates || null,
            status,
            message: requirement.description || 'No message provided.',
          };
        }));
        setError('');
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Unable to load appointment requests.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    loadAppointments();
    const interval = window.setInterval(loadAppointments, 15000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const filters = [
    'All',
    'Pending',
    'Accepted',
    'In progress',
    'Payment due',
    'Completed',
    'Rejected',
    'Cancelled'
  ];

  const counts = {
    All: requests.length,
    Pending: requests.filter(
      (request) => request.status === 'Pending'
    ).length,
    Accepted: requests.filter((request) => request.status === 'Accepted').length,
    'In progress': requests.filter((request) => request.status === 'In progress').length,
    'Payment due': requests.filter((request) => request.status === 'Payment due').length,
    Completed: requests.filter((request) => request.status === 'Completed').length,
    Rejected: requests.filter((request) => request.status === 'Rejected').length,
    Cancelled: requests.filter((request) => request.status === 'Cancelled').length,
  };

  const filteredRequests = requests.filter(
    (request) =>
      activeFilter === 'All' || request.status === activeFilter
  );

  const hasActiveCommitment = requests.some(request =>
    (
      ['ACCEPTED', 'CONFIRMED'].includes(request.rawStatus) &&
      new Date(request.scheduledEnd) > new Date()
    ) ||
    ['IN_PROGRESS', 'SESSION_COMPLETED'].includes(request.rawStatus) ||
    (
      request.rawStatus === 'COMPLETED' &&
      ['PENDING', 'FAILED'].includes(request.paymentStatus)
    )
  );

  const updateStatus = async (id, status) => {
    setActingOn(id);
    try {
      const request = requests.find(item => item.id === id);
      const locationFix = status === 'Accepted' && request?.mode === 'Offline'
        ? await getCurrentLocationFix()
        : null;
      const { data } = await api.post(
        `/appointments/${id}/${status === 'Accepted' ? 'accept' : 'reject'}`,
        locationFix ? { locationFix } : undefined
      );
      const appointment = data.appointment;
      setRequests((currentRequests) =>
        currentRequests.map((request) =>
          request.id === id ? {
            ...request,
            status: appointmentDisplayStatus(appointment),
            rawStatus: appointment.status,
            paymentStatus: appointment.paymentStatus,
            sessionId: appointment.sessionId,
            canCancel: ['PENDING', 'ACCEPTED', 'CONFIRMED'].includes(appointment.status) &&
              (!appointment.sessionId || appointment.sessionId.status === 'SCHEDULED'),
          } : request
        )
      );
      setSelectedRequest((currentRequest) =>
        currentRequest?.id === id
          ? { ...currentRequest, status: appointmentDisplayStatus(appointment) }
          : currentRequest
      );
      setError('');
      setNotice(`Appointment ${status.toLowerCase()} successfully.`);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to update the appointment request.'));
    } finally {
      setActingOn('');
    }
  };

  const cancelAppointment = async id => {
    setActingOn(id);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post(`/appointments/${id}/cancel`);
      setRequests(current => current.map(request =>
        request.id === id
          ? {
              ...request,
              rawStatus: data.appointment.status,
              status: appointmentDisplayStatus(data.appointment),
              paymentStatus: data.appointment.paymentStatus,
              canCancel: false,
              sessionId: request.sessionId && {
                ...request.sessionId,
                status: 'CANCELLED',
              },
            }
          : request
      ));
      setSelectedRequest(current => current?.id === id
        ? { ...current, status: 'Cancelled', rawStatus: 'CANCELLED', canCancel: false }
        : current);
      setNotice('Session cancelled.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to cancel this session.'));
    } finally {
      setActingOn('');
    }
  };

  const formatDate = (dateString) => {
    return new Date(`${dateString}T00:00:00`).toLocaleDateString(
      'en-IN',
      {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      }
    );
  };

  const formatTime = (timeString) => {
    const [hours, minutes] = timeString.split(':').map(Number);
    const date = new Date();
    date.setHours(hours, minutes, 0, 0);

    return date.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true
    });
  };

  const getStatusClass = (status) => {
    if (status === 'Accepted') return 'appointment-request-accepted';
    if (status === 'Rejected') return 'appointment-request-rejected';
    return 'appointment-request-pending';
  };

  return (
    <TutorLayout>
      <div className="appointment-requests-page">
        <div className="appointment-requests-header">
          <span className="appointment-requests-eyebrow">
            <CalendarDays size={17} />
            SESSION MANAGEMENT
          </span>

          <h1>Appointment Requests</h1>

          <p>
            Review student requests and manage your upcoming
            teaching sessions.
          </p>
        </div>

        {notice && (
          <div className="appointment-requests-notice">
            <CheckCircle size={19} />
            <span>{notice}</span>

            <button
              type="button"
              onClick={() => setNotice('')}
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        )}
        {error && <div className="appointment-requests-notice" role="alert">{error}</div>}
        {hasActiveCommitment && (
          <p role="status">
            You have an active appointment. You can accept another request after it is
            completed and any required payment is settled.
          </p>
        )}

        <div className="appointment-requests-stats">
          <div className="appointment-request-stat">
            <span className="appointment-request-stat-icon pending">
              <Clock size={21} />
            </span>

            <div>
              <p>Pending Requests</p>
              <h2>{counts.Pending}</h2>
            </div>
          </div>

          <div className="appointment-request-stat">
            <span className="appointment-request-stat-icon accepted">
              <CheckCircle size={21} />
            </span>

            <div>
              <p>Accepted Appointments</p>
              <h2>{counts.Accepted}</h2>
            </div>
          </div>

          <div className="appointment-request-stat">
            <span className="appointment-request-stat-icon total">
              <BookOpen size={21} />
            </span>

            <div>
              <p>Total Requests</p>
              <h2>{counts.All}</h2>
            </div>
          </div>
        </div>

        <section className="appointment-requests-panel">
          <div className="appointment-requests-panel-header">
            <div>
              <h2>Student Requests</h2>
              <p>Check the details before responding.</p>
            </div>

            <span className="appointment-requests-total">
              {filteredRequests.length} requests
            </span>
          </div>

          <div className="appointment-requests-filters">
            {filters.map((filter) => (
              <button
                key={filter}
                type="button"
                className={
                  activeFilter === filter ? 'active' : ''
                }
                onClick={() => setActiveFilter(filter)}
              >
                {filter}
                <span>{counts[filter]}</span>
              </button>
            ))}
          </div>

          {loading ? (
            <div className="appointment-requests-empty">Loading appointment requests...</div>
          ) : <div className="appointment-requests-list">
            {filteredRequests.map((request) => (
              <article
                className="appointment-request-card"
                key={request.id}
              >
                <div className="appointment-request-card-top">
                  <div className="appointment-request-student">
                    <div className="appointment-request-avatar">
                      {request.initials}
                    </div>

                    <div>
                      <h3>{request.student}</h3>
                      <p>{request.subject}</p>
                    </div>
                  </div>

                  <span
                    className={`appointment-request-status ${getStatusClass(
                      request.status
                    )}`}
                  >
                    {request.status}
                  </span>
                </div>

                <div className="appointment-request-topic">
                  <span>Requested topic</span>
                  <h4>{request.topic}</h4>

                  <span
                    className={`appointment-request-difficulty ${request.difficulty.toLowerCase()}`}
                  >
                    {request.difficulty} difficulty
                  </span>
                </div>

                <div className="appointment-request-details">
                  <div>
                    <CalendarDays size={17} />
                    <span>{formatDate(request.date)}</span>
                  </div>

                  <div>
                    <Clock size={17} />
                    <span>{formatTime(request.time)}</span>
                  </div>

                  <div>
                    {request.mode === 'Online' ? (
                      <Video size={17} />
                    ) : (
                      <MapPin size={17} />
                    )}
                    <span>{request.mode}</span>
                  </div>

                  <div>
                    <Clock size={17} />
                    <span>{request.duration} minutes</span>
                  </div>
                </div>

                {request.location && (
                  <div className="appointment-request-location">
                    <MapPin size={16} />
                    <span>{request.location}</span>
                  </div>
                )}
                {request.mode === 'Offline' && request.status === 'Pending' && (
                  <p className="appointment-request-location">
                    Accepting this in-person appointment checks your current GPS location
                    and asks your browser for permission.
                  </p>
                )}

                <div className="appointment-request-card-footer">
                  <div className="appointment-request-price">
                    <span>Session fee</span>
                    <strong>
                      <IndianRupee size={17} />
                      {request.amount.toLocaleString('en-IN')}
                    </strong>
                  </div>

                  <div className="appointment-request-actions">
                    <button
                      type="button"
                      className="appointment-request-details-btn"
                      onClick={() => setSelectedRequest(request)}
                    >
                      View Details
                    </button>

                    {request.status === 'Pending' && (
                      <>
                        <button
                          type="button"
                          className="appointment-request-accept-btn"
                          onClick={() =>
                            updateStatus(request.id, 'Accepted')
                          }
                          disabled={actingOn === request.id || hasActiveCommitment}
                          title={hasActiveCommitment ? 'Complete your active appointment first.' : undefined}
                        >
                          <CheckCircle size={16} />
                          {actingOn === request.id ? 'Checking location...' : 'Accept'}
                        </button>

                        <button
                          type="button"
                          className="appointment-request-decline-btn"
                          onClick={() =>
                            updateStatus(request.id, 'Rejected')
                          }
                          disabled={actingOn === request.id}
                        >
                          <XCircle size={16} />
                          Decline
                        </button>
                      </>
                    )}
                    {request.canCancel && (
                      <button
                        type="button"
                        className="appointment-request-decline-btn"
                        onClick={() => cancelAppointment(request.id)}
                        disabled={actingOn === request.id}
                      >
                        <XCircle size={16} />
                        {actingOn === request.id ? 'Cancelling...' : 'Cancel session'}
                      </button>
                    )}
                  </div>
                </div>
                {request.mode === 'Offline' &&
                  ['ACCEPTED', 'CONFIRMED', 'IN_PROGRESS'].includes(request.rawStatus) && (
                    <Suspense fallback={<p>Loading live-location controls...</p>}>
                      <LiveLocationPanel
                        appointmentId={request.id}
                        otherParticipantLabel="Student"
                        studentCoordinates={request.locationCoordinates}
                      />
                    </Suspense>
                  )}
                {request.sessionId && (
                  <Suspense fallback={<p>Loading session actions...</p>}>
                    <SessionLifecyclePanel
                      appointment={{ ...request, _id: request.id }}
                      role="tutor"
                      onAppointmentChanged={update => {
                        setRequests(current => current.map(item => {
                          if (item.id !== request.id) return item;
                          const rawStatus = update.status ?? item.rawStatus;
                          const sessionId = update.sessionId ?? item.sessionId;
                          const sessionStatus = update.sessionStatus ??
                            (item.sessionId && typeof item.sessionId === 'object'
                              ? item.sessionId.status
                              : undefined);
                          const nextSessionId = sessionId && typeof sessionId === 'object'
                            ? { ...sessionId, status: sessionStatus }
                            : sessionId
                              ? { _id: sessionId, status: sessionStatus }
                              : null;
                          const paymentStatus = update.paymentStatus ?? item.paymentStatus;
                          return {
                            ...item,
                            rawStatus,
                            paymentStatus,
                            sessionId: nextSessionId,
                            canCancel: ['PENDING', 'ACCEPTED', 'CONFIRMED'].includes(rawStatus) &&
                              (!sessionStatus || sessionStatus === 'SCHEDULED'),
                            status: appointmentDisplayStatus({ status: rawStatus, paymentStatus }),
                          };
                        }));
                      }}
                    />
                  </Suspense>
                )}
              </article>
            ))}

            {filteredRequests.length === 0 && (
              <div className="appointment-requests-empty">
                <UserRound size={38} />
                <h3>No requests found</h3>
                <p>
                  There are no {activeFilter.toLowerCase()} appointment
                  requests to display.
                </p>
              </div>
            )}
          </div>}
        </section>

        {selectedRequest && (
          <div
            className="appointment-request-modal-overlay"
            onClick={() => setSelectedRequest(null)}
          >
            <section
              className="appointment-request-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="appointment-request-modal-title"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="appointment-request-modal-header">
                <div>
                  <span className="appointment-requests-eyebrow">
                    APPOINTMENT DETAILS
                  </span>

                  <h2 id="appointment-request-modal-title">
                    {selectedRequest.student}
                  </h2>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedRequest(null)}
                  aria-label="Close appointment details"
                >
                  ×
                </button>
              </div>

              <div className="appointment-request-modal-body">
                <div className="appointment-request-detail-row">
                  <span>Subject</span>
                  <strong>{selectedRequest.subject}</strong>
                </div>

                <div className="appointment-request-detail-row">
                  <span>Topic</span>
                  <strong>{selectedRequest.topic}</strong>
                </div>

                <div className="appointment-request-detail-row">
                  <span>Difficulty</span>
                  <strong>{selectedRequest.difficulty}</strong>
                </div>

                <div className="appointment-request-detail-row">
                  <span>Date and time</span>
                  <strong>
                    {formatDate(selectedRequest.date)} at{' '}
                    {formatTime(selectedRequest.time)}
                  </strong>
                </div>

                <div className="appointment-request-detail-row">
                  <span>Teaching mode</span>
                  <strong>{selectedRequest.mode}</strong>
                </div>

                <div className="appointment-request-detail-row">
                  <span>Duration</span>
                  <strong>
                    {selectedRequest.duration} minutes
                  </strong>
                </div>

                {selectedRequest.location && (
                  <div className="appointment-request-detail-row">
                    <span>Location</span>
                    <strong>{selectedRequest.location}</strong>
                  </div>
                )}
                {selectedRequest.mode === 'Offline' &&
                  selectedRequest.status === 'Pending' && (
                    <p>
                      Accepting this in-person appointment checks your current GPS
                      location and asks your browser for permission.
                    </p>
                  )}

                <div className="appointment-request-detail-row">
                  <span>Estimated session fee</span>
                  <strong>
                    ₹
                    {selectedRequest.amount.toLocaleString('en-IN')}
                  </strong>
                </div>

                <div className="appointment-request-message">
                  <span>Student's message</span>
                  <p>{selectedRequest.message}</p>
                </div>
              </div>

              <div className="appointment-request-modal-footer">
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setSelectedRequest(null)}
                >
                  Close
                </button>

                {selectedRequest.status === 'Pending' && (
                  <>
                    <button
                      type="button"
                      className="appointment-request-decline-btn"
                      onClick={() =>
                        updateStatus(
                          selectedRequest.id,
                          'Rejected'
                        )
                      }
                    >
                      <XCircle size={17} />
                      Decline
                    </button>

                    <button
                      type="button"
                      className="appointment-request-accept-btn"
                      onClick={() =>
                        updateStatus(
                          selectedRequest.id,
                          'Accepted'
                        )
                      }
                    >
                      <CheckCircle size={17} />
                      Accept Request
                    </button>
                  </>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </TutorLayout>
  );
}

export default AppointmentRequests;