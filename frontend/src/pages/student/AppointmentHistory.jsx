
import { lazy, Suspense, useEffect, useState } from 'react';
import {
  CalendarDays,
  Clock,
  MapPin,
  Video,
  Star,
  BookOpen,
  XCircle,
  CheckCircle2,
  CalendarClock
} from 'lucide-react';
import StudentLayout from '../../layouts/StudentLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import { appointmentDisplayStatus } from './appointmentStatus.js';

const LiveLocationPanel = lazy(() => import('../../components/LiveLocationPanel.jsx'));
const SessionLifecyclePanel = lazy(() => import('../../components/SessionLifecyclePanel.jsx'));

const filters = ['All', 'Upcoming', 'Payment due', 'Completed', 'Cancelled'];

function AppointmentHistory() {
  const [appointments, setAppointments] = useState([]);
  const [activeFilter, setActiveFilter] = useState('All');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadAppointments = async () => {
      try {
        const { data } = await api.get('/appointments', { params: { limit: 100 } });
        if (!active) return;
        setAppointments(data.appointments.map((appointment) => {
          const start = new Date(appointment.scheduledStart);
          const requirement = appointment.requirementId || {};
          const status = appointmentDisplayStatus(appointment);
          return {
            id: appointment._id,
            tutorName: appointment.tutorId?.userId?.name || 'Tutor',
            subject: requirement.subjectId?.name || 'Learning request',
            topic: requirement.customTopic || requirement.description || 'Topic not specified',
            date: start.toISOString().slice(0, 10),
            time: start.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
            duration: `${appointment.durationMinutes} minutes`,
            durationMinutes: appointment.durationMinutes,
            mode: appointment.teachingMode === 'ONLINE' ? 'Online' : 'Offline',
            rawStatus: appointment.status,
            paymentStatus: appointment.paymentStatus,
            sessionId: appointment.sessionId,
            locationCoordinates: appointment.location?.coordinates?.coordinates || null,
            amount: Math.round(appointment.amountPaise / 100),
            status,
            canCancel: ['PENDING', 'ACCEPTED', 'CONFIRMED'].includes(appointment.status) &&
              (!appointment.sessionId || appointment.sessionId.status === 'SCHEDULED'),
          };
        }));
        setError('');
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Unable to load your appointments.'));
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

  const filteredAppointments =
    activeFilter === 'All'
      ? appointments
      : appointments.filter((appointment) => appointment.status === activeFilter);

  const upcomingCount = appointments.filter(
    (appointment) => appointment.status === 'Upcoming'
  ).length;

  const completedCount = appointments.filter(
    (appointment) => appointment.status === 'Completed'
  ).length;

  const cancelledCount = appointments.filter(
    (appointment) => appointment.status === 'Cancelled'
  ).length;

  const cancelAppointment = async (appointmentId) => {
    try {
      await api.post(`/appointments/${appointmentId}/cancel`);
      setAppointments((currentAppointments) =>
        currentAppointments.map((appointment) =>
          appointment.id === appointmentId
            ? {
                ...appointment,
                rawStatus: 'CANCELLED',
                status: 'Cancelled',
                canCancel: false,
                sessionId: appointment.sessionId && {
                  ...appointment.sessionId,
                  status: 'CANCELLED',
                },
              }
            : appointment
        )
      );
      setError('');
      setNotice('Appointment cancelled.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to cancel this appointment.'));
    }
  };

  const updateLifecycle = (appointmentId, update) => {
    setAppointments(current => current.map(appointment => {
      if (appointment.id !== appointmentId) return appointment;
      const rawStatus = update.status ?? appointment.rawStatus;
      const sessionId = update.sessionId ?? appointment.sessionId;
      const sessionStatus = update.sessionStatus ??
        (appointment.sessionId && typeof appointment.sessionId === 'object'
          ? appointment.sessionId.status
          : undefined);
      const nextSessionId = sessionId && typeof sessionId === 'object'
        ? { ...sessionId, status: sessionStatus }
        : sessionId
          ? { _id: sessionId, status: sessionStatus }
          : null;
      const next = {
        ...appointment,
        rawStatus,
        paymentStatus: update.paymentStatus ?? appointment.paymentStatus,
        sessionId: nextSessionId,
        canCancel: ['PENDING', 'ACCEPTED', 'CONFIRMED'].includes(rawStatus) &&
          (!sessionStatus || sessionStatus === 'SCHEDULED'),
      };
      return { ...next, status: appointmentDisplayStatus(next) };
    }));
  };

  const getStatusIcon = (status) => {
    if (status === 'Upcoming') {
      return <CalendarClock size={16} />;
    }

    if (status === 'Completed') {
      return <CheckCircle2 size={16} />;
    }

    return <XCircle size={16} />;
  };

  return (
    <StudentLayout>
      <div className="appointment-history-page">
        <div className="appointment-page-heading">
          <div>
            <h1>My Appointments</h1>
            <p>Manage your tutoring sessions and view your learning history.</p>
          </div>
        </div>

        {notice && (
          <div className="appointment-notice" role="status">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')}>
              Dismiss
            </button>
          </div>
        )}
        {error && <div className="appointment-notice" role="alert">{error}</div>}

        <div className="appointment-summary-grid">
          <div className="appointment-summary-card">
            <div className="appointment-summary-icon upcoming-icon">
              <CalendarClock size={22} />
            </div>
            <div>
              <span>Upcoming</span>
              <strong>{upcomingCount}</strong>
            </div>
          </div>

          <div className="appointment-summary-card">
            <div className="appointment-summary-icon completed-icon">
              <CheckCircle2 size={22} />
            </div>
            <div>
              <span>Completed</span>
              <strong>{completedCount}</strong>
            </div>
          </div>

          <div className="appointment-summary-card">
            <div className="appointment-summary-icon cancelled-icon">
              <XCircle size={22} />
            </div>
            <div>
              <span>Cancelled</span>
              <strong>{cancelledCount}</strong>
            </div>
          </div>
        </div>

        <div className="appointment-filter-bar">
          {filters.map((filter) => (
            <button
              type="button"
              key={filter}
              className={`appointment-filter-button ${
                activeFilter === filter ? 'active' : ''
              }`}
              onClick={() => setActiveFilter(filter)}
            >
              {filter}
            </button>
          ))}
        </div>

        <div className="appointment-list">
          {loading ? (
            <div className="card appointment-empty-state"><p>Loading appointments...</p></div>
          ) : filteredAppointments.length > 0 ? (
            filteredAppointments.map((appointment) => (
              <article className="card appointment-card" key={appointment.id}>
                <div className="appointment-card-top">
                  <div className="appointment-tutor-avatar">
                    {appointment.tutorName.charAt(0)}
                  </div>

                  <div className="appointment-tutor-info">
                    <h2>{appointment.tutorName}</h2>
                    <p>{appointment.subject}</p>
                    <span className="appointment-topic">
                      <BookOpen size={14} />
                      Topic: {appointment.topic}
                    </span>
                  </div>

                  <span
                    className={`appointment-status appointment-status-${appointment.status.toLowerCase()}`}
                  >
                    {getStatusIcon(appointment.status)}
                    {appointment.status}
                  </span>
                </div>

                <div className="appointment-details-grid">
                  <div className="appointment-detail">
                    <CalendarDays size={17} />
                    <div>
                      <span>Date</span>
                      <strong>
                        {new Date(
                          `${appointment.date}T00:00:00`
                        ).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric'
                        })}
                      </strong>
                    </div>
                  </div>

                  <div className="appointment-detail">
                    <Clock size={17} />
                    <div>
                      <span>Time & duration</span>
                      <strong>
                        {appointment.time} · {appointment.duration}
                      </strong>
                    </div>
                  </div>

                  <div className="appointment-detail">
                    {appointment.mode === 'Online' ? (
                      <Video size={17} />
                    ) : (
                      <MapPin size={17} />
                    )}
                    <div>
                      <span>Session mode</span>
                      <strong>{appointment.mode}</strong>
                    </div>
                  </div>

                  <div className="appointment-detail">
                    <Star size={17} />
                    <div>
                      <span>Session fee</span>
                      <strong>₹{appointment.amount}</strong>
                    </div>
                  </div>
                </div>

                <div className="appointment-card-actions">
                  {appointment.canCancel && (
                    <button
                      type="button"
                      className="btn btn-outline appointment-cancel-button"
                      onClick={() => cancelAppointment(appointment.id)}
                    >
                      <XCircle size={17} />
                      Cancel appointment
                    </button>
                  )}

                  {appointment.status === 'Cancelled' && (
                    <span className="appointment-cancelled-note">
                      This session has been cancelled.
                    </span>
                  )}
                </div>
                {appointment.mode === 'Offline' &&
                  ['ACCEPTED', 'CONFIRMED', 'IN_PROGRESS'].includes(appointment.rawStatus) && (
                    <Suspense fallback={<p>Loading live-location controls...</p>}>
                      <LiveLocationPanel
                        appointmentId={appointment.id}
                        otherParticipantLabel="Tutor"
                        studentCoordinates={appointment.locationCoordinates}
                      />
                    </Suspense>
                  )}
                {appointment.sessionId && (
                  <Suspense fallback={<p>Loading session actions...</p>}>
                    <SessionLifecyclePanel
                      appointment={{ ...appointment, _id: appointment.id }}
                      role="student"
                      onAppointmentChanged={update => updateLifecycle(appointment.id, update)}
                    />
                  </Suspense>
                )}
              </article>
            ))
          ) : (
            <div className="card appointment-empty-state">
              <CalendarDays size={42} />
              <h2>No appointments found</h2>
              <p>
                There are no {activeFilter.toLowerCase()} sessions to display.
              </p>
            </div>
          )}
        </div>

      </div>
    </StudentLayout>
  );
}

export default AppointmentHistory;
