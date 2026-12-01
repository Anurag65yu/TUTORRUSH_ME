import { lazy, Suspense, useContext, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CalendarDays,
  BookOpen,
  UserRound,
  Clock,
  MapPin,
  Video,
  ArrowRight,
  CheckCircle,
  GraduationCap,
  Send,
} from 'lucide-react';

import StudentLayout from '../../layouts/StudentLayout.jsx';
import AuthContext from '../../context/AuthContext.jsx';
import { api, errorMessage } from '../../services/api.js';

const LiveLocationPanel = lazy(() => import('../../components/LiveLocationPanel.jsx'));
const SessionLifecyclePanel = lazy(() => import('../../components/SessionLifecyclePanel.jsx'));

function StudentDashboard() {
  const { user } = useContext(AuthContext);
  const [appointments, setAppointments] = useState([]);
  const [requirements, setRequirements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      try {
        const [appointmentsResponse, requirementsResponse] = await Promise.all([
          api.get('/appointments', { params: { limit: 100 } }),
          api.get('/requirements', { params: { limit: 100 } }),
        ]);
        if (!active) return;
        setAppointments(appointmentsResponse.data.appointments);
        setRequirements(requirementsResponse.data.requirements);
        setError('');
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Unable to load your dashboard.'));
      } finally {
        if (active) setLoading(false);
      }
    };
    loadDashboard();
    const interval = window.setInterval(loadDashboard, 15000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const upcomingAppointments = appointments.filter((appointment) =>
    ['ACCEPTED', 'CONFIRMED', 'IN_PROGRESS'].includes(appointment.status)
  );
  const completedCount = appointments.filter((appointment) => appointment.status === 'COMPLETED').length;
  const lifecycleAppointments = appointments.filter((appointment) =>
    appointment.sessionId &&
    !['CANCELLED', 'REJECTED'].includes(appointment.status) &&
    !(appointment.status === 'COMPLETED' && appointment.paymentStatus === 'PAID')
  ).slice(0, 3);
  const activeRequirementCount = requirements.filter((item) => item.status === 'ACTIVE').length;
  const stats = [
    { title: 'Upcoming Sessions', value: upcomingAppointments.length, icon: CalendarDays, color: 'purple' },
    { title: 'Open Requests', value: activeRequirementCount, icon: Send, color: 'orange' },
    { title: 'Completed Sessions', value: completedCount, icon: CheckCircle, color: 'green' },
  ];

  const upcomingSessions = upcomingAppointments.slice(0, 3).map((appointment) => {
    const start = new Date(appointment.scheduledStart);
    const requirement = appointment.requirementId || {};
    return {
      id: appointment._id,
      subject: requirement.subjectId?.name || 'Learning request',
      topic: requirement.customTopic || requirement.description || 'Tutoring session',
      tutor: appointment.tutorId?.userId?.name || 'Tutor',
      date: start.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }),
      time: start.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }),
      mode: appointment.teachingMode === 'ONLINE' ? 'Online' : 'Offline',
      sessionId: appointment.sessionId,
      paymentStatus: appointment.paymentStatus,
    };
  });

  const updateLifecycle = (appointmentId, update) => {
    setAppointments(current => current.map(appointment => appointment._id !== appointmentId
      ? appointment
      : {
        ...appointment,
        status: update.status ?? appointment.status,
        paymentStatus: update.paymentStatus ?? appointment.paymentStatus,
        sessionId: update.sessionId ?? appointment.sessionId,
      }));
  };

  return (
    <StudentLayout>
      <div className="student-dashboard">
        <section className="student-dashboard-welcome">
          <div className="student-dashboard-welcome-content">
            <span className="student-dashboard-eyebrow">
              STUDENT DASHBOARD
            </span>

            <h1>Welcome back, {user?.name || 'Student'}!</h1>

            <p>
              Tell us what you need help with. Verified tutors who are online can accept your request.
            </p>

            <Link
              to="/student/requirements/new"
              className="btn btn-primary student-dashboard-main-button"
            >
              <Send size={18} />
              Request a Tutor
              <ArrowRight size={17} />
            </Link>
          </div>

          <div className="student-dashboard-welcome-icon">
            <GraduationCap size={90} strokeWidth={1.4} />
          </div>
        </section>

        {error && <div className="student-dashboard-feedback" role="alert">{error}</div>}
        {loading && <div className="student-dashboard-feedback" role="status">Loading your dashboard...</div>}

        <section className="student-dashboard-stats">
          {stats.map((stat) => {
            const Icon = stat.icon;

            return (
              <div className="student-dashboard-stat-card" key={stat.title}>
                <div
                  className={`student-dashboard-stat-icon ${stat.color}`}
                >
                  <Icon size={23} />
                </div>

                <div>
                  <p>{stat.title}</p>
                  <h2>{stat.value}</h2>
                </div>
              </div>
            );
          })}
        </section>

        <section className="student-dashboard-quick-actions">
          <div className="student-dashboard-section-heading">
            <div>
              <h2>Quick Actions</h2>
              <p>Everything you need to continue learning.</p>
            </div>
          </div>

          <div className="student-dashboard-action-grid">
            <Link
              to="/student/requirements/new"
              className="student-dashboard-action-card"
            >
              <div className="student-dashboard-action-icon purple">
                <Send size={24} />
              </div>
              <div>
                <h3>Request a Tutor</h3>
                <p>Describe what you need and choose a session time.</p>
              </div>
              <ArrowRight size={19} className="student-dashboard-action-arrow" />
            </Link>

            <Link
              to="/student/appointments"
              className="student-dashboard-action-card"
            >
              <div className="student-dashboard-action-icon orange">
                <CalendarDays size={24} />
              </div>
              <div>
                <h3>My Appointments</h3>
                <p>View your learning sessions.</p>
              </div>
              <ArrowRight size={19} className="student-dashboard-action-arrow" />
            </Link>

            <Link
              to="/student/profile"
              className="student-dashboard-action-card"
            >
              <div className="student-dashboard-action-icon green">
                <UserRound size={24} />
              </div>
              <div>
                <h3>My Profile</h3>
                <p>Manage your personal details.</p>
              </div>
              <ArrowRight size={19} className="student-dashboard-action-arrow" />
            </Link>
          </div>
        </section>

        {upcomingAppointments.some((appointment) => appointment.teachingMode === 'OFFLINE') && (
          <section className="student-dashboard-location-banners" aria-label="Live session locations">
            {upcomingAppointments
              .filter((appointment) => appointment.teachingMode === 'OFFLINE')
              .map((appointment) => (
                <Suspense key={appointment._id} fallback={<p>Loading live location...</p>}>
                  <LiveLocationPanel
                    appointmentId={appointment._id}
                    otherParticipantLabel="Tutor"
                    studentCoordinates={appointment.location?.coordinates?.coordinates || null}
                  />
                </Suspense>
              ))}
          </section>
        )}

        <section className="student-dashboard-main-grid">
          <div className="student-dashboard-panel">
            <div className="student-dashboard-section-heading">
              <div>
                <h2>My Learning Requests</h2>
                <p>Verified tutors can accept requests while they are online.</p>
              </div>

              <Link
                to="/student/requirements/new"
                className="student-dashboard-view-all"
              >
                New request <ArrowRight size={16} />
              </Link>
            </div>

            <div className="student-dashboard-session-list">
              {requirements.slice(0, 5).map((requirement) => (
                <article className="student-dashboard-session-card" key={requirement._id}>
                  <div className="student-dashboard-session-date">
                    <BookOpen size={21} />
                  </div>
                  <div className="student-dashboard-session-info">
                    <span className="student-dashboard-session-subject">
                      {requirement.subjectId?.name || 'Learning request'}
                    </span>
                    <h3>{requirement.topicId?.name || requirement.customTopic}</h3>
                    <p>Status: {requirement.status}</p>
                    <small>
                      {requirement.preferredTimeSlots?.[0]?.startAt
                        ? new Date(requirement.preferredTimeSlots[0].startAt).toLocaleString('en-IN')
                        : 'Session time not set'}
                    </small>
                  </div>
                </article>
              ))}
              {!loading && requirements.length === 0 && (
                <p>No learning requests yet. Create a request and available tutors can accept it.</p>
              )}
            </div>
          </div>

          <div className="student-dashboard-panel">
            <div className="student-dashboard-section-heading">
              <div>
                <h2>Upcoming Sessions</h2>
                <p>Your next learning sessions.</p>
              </div>

              <Link
                to="/student/appointments"
                className="student-dashboard-view-all"
              >
                View all <ArrowRight size={16} />
              </Link>
            </div>

            <div className="student-dashboard-session-list">
              {upcomingSessions.map((session) => (
                <article
                  className="student-dashboard-session-card"
                  key={session.id}
                >
                  <div className="student-dashboard-session-date">
                    <CalendarDays size={21} />
                  </div>

                  <div className="student-dashboard-session-info">
                    <span className="student-dashboard-session-subject">
                      {session.subject}
                    </span>

                    <h3>{session.topic}</h3>
                    <p>With {session.tutor}</p>

                    <div className="student-dashboard-session-meta">
                      <span>
                        <Clock size={14} />
                        {session.date}
                      </span>

                      <span>
                        {session.mode === 'Online' ? (
                          <Video size={14} />
                        ) : (
                          <MapPin size={14} />
                        )}
                        {session.mode}
                      </span>
                    </div>

                    <small>{session.time}</small>
                    {session.sessionId && (
                      <Suspense fallback={<p>Loading session actions...</p>}>
                        <SessionLifecyclePanel
                          appointment={{
                            ...appointments.find(appointment => appointment._id === session.id),
                            _id: session.id,
                          }}
                          role="student"
                          onAppointmentChanged={update => updateLifecycle(session.id, update)}
                        />
                      </Suspense>
                    )}
                  </div>
                </article>
              ))}
              {!loading && upcomingSessions.length === 0 && (
                <p>No upcoming sessions yet.</p>
              )}
              {lifecycleAppointments.length > 0 && lifecycleAppointments.map(appointment => {
                if (upcomingSessions.some(session => session.id === appointment._id)) return null;
                return (
                  <article className="student-dashboard-session-card" key={`lifecycle-${appointment._id}`}>
                    <div className="student-dashboard-session-info">
                      <span className="student-dashboard-session-subject">Session update</span>
                      <h3>{appointment.requirementId?.customTopic || 'Tutoring session'}</h3>
                      <p>Status: {appointment.status === 'SESSION_COMPLETED' ? 'Payment due' : appointment.status}</p>
                      <Suspense fallback={<p>Loading session actions...</p>}>
                        <SessionLifecyclePanel
                          appointment={{ ...appointment, _id: appointment._id }}
                          role="student"
                          onAppointmentChanged={update => updateLifecycle(appointment._id, update)}
                        />
                      </Suspense>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="student-dashboard-learning-note">
              <BookOpen size={19} />
              <p>
                <strong>Keep learning!</strong>
                <span>
                  Consistent practice helps you understand difficult topics.
                </span>
              </p>
            </div>
          </div>
        </section>

      </div>
    </StudentLayout>
  );
}

export default StudentDashboard;