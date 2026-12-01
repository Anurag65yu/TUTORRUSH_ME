
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  Clock,
  IndianRupee,
  Star,
  Users,
  ArrowRight,
  CheckCircle2,
  XCircle,
  Video,
  MapPin,
  GraduationCap,
  Power,
} from 'lucide-react';
import TutorLayout from '../../layouts/TutorLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import { getCurrentLocationFix } from '../../services/location.js';

const LiveLocationPanel = lazy(() => import('../../components/LiveLocationPanel.jsx'));
const SessionLifecyclePanel = lazy(() => import('../../components/SessionLifecyclePanel.jsx'));

function TutorDashboard() {
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [openRequirements, setOpenRequirements] = useState([]);
  const [tutorProfile, setTutorProfile] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const loadOpenRequirements = useCallback(async () => {
    const { data } = await api.get('/requirements/open');
    setOpenRequirements(data.requirements.map((requirement) => ({
      ...requirement,
      startAt: requirement.preferredTimeSlots?.[0]?.startAt,
      topic: requirement.topicId?.name || requirement.customTopic || 'Teaching request',
    })));
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      const { data: profileResponse } = await api.get('/tutors/profile');
      const profile = profileResponse.profile;
      setTutorProfile(profile);
      if (!profile || profile.applicationStatus === 'DRAFT') {
        setRequests([]);
        setOpenRequirements([]);
        navigate('/tutor/application', { replace: true });
        return;
      }
      if (profile.applicationStatus !== 'APPROVED' || profile.profileStatus !== 'ACTIVE') {
        setRequests([]);
        setOpenRequirements([]);
        setError('');
        return;
      }
      const { data: appointmentsResponse } = await api.get('/appointments', {
        params: { limit: 100 },
      });
      if (profile?.applicationStatus === 'APPROVED' && profile?.acceptingRequests) {
        await loadOpenRequirements();
      } else {
        setOpenRequirements([]);
      }
      setRequests(appointmentsResponse.appointments.map((appointment) => {
        const start = new Date(appointment.scheduledStart);
        const studentName = appointment.studentId?.userId?.name || 'Student';
        const requirement = appointment.requirementId || {};
        return {
          id: appointment._id,
          studentName,
          subject: requirement.subjectId?.name || 'Learning request',
          topic: requirement.customTopic || requirement.description || 'Topic not specified',
          date: start.toISOString().slice(0, 10),
          time: start.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
          mode: appointment.teachingMode === 'ONLINE' ? 'Online' : 'Offline',
          studentId: appointment.studentId?._id,
          scheduledStart: appointment.scheduledStart,
          durationMinutes: appointment.durationMinutes,
          status: appointment.status === 'PENDING'
            ? 'Pending'
            : appointment.status === 'REJECTED'
              ? 'Rejected'
              : appointment.status === 'CANCELLED'
                ? 'Cancelled'
                : appointment.status === 'IN_PROGRESS'
                  ? 'In progress'
                  : appointment.status === 'SESSION_COMPLETED' ||
                      (appointment.status === 'COMPLETED' && appointment.paymentStatus !== 'PAID')
                    ? 'Payment due'
                : appointment.status === 'COMPLETED'
                  ? 'Completed'
                  : 'Accepted',
          rawStatus: appointment.status,
          paymentStatus: appointment.paymentStatus,
          sessionId: appointment.sessionId,
          locationCoordinates: appointment.location?.coordinates?.coordinates || null,
        };
      }));
      setError('');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to load your tutor dashboard.'));
    } finally {
      setLoading(false);
    }
  }, [loadOpenRequirements, navigate]);

  useEffect(() => {
    const timer = setTimeout(loadDashboard, 0);
    return () => clearTimeout(timer);
  }, [loadDashboard]);

  useEffect(() => {
    const interval = window.setInterval(() => {
      loadDashboard().catch((requestError) => {
        setError(errorMessage(requestError, 'Unable to refresh appointment status.'));
      });
    }, 15000);
    return () => window.clearInterval(interval);
  }, [loadDashboard]);

  useEffect(() => {
    if (!tutorProfile?.acceptingRequests) return undefined;
    const timer = setInterval(() => {
      loadOpenRequirements().catch((requestError) => {
        setError(errorMessage(requestError, 'Unable to refresh teaching requests.'));
      });
    }, 20_000);
    return () => clearInterval(timer);
  }, [tutorProfile?.acceptingRequests, loadOpenRequirements]);

  const pendingCount = requests.filter(
    (request) => request.status === 'Pending'
  ).length;
  const upcomingSessions = useMemo(() => requests.filter(
    (request) => request.sessionId &&
      !['CANCELLED', 'REJECTED'].includes(request.rawStatus) &&
      !(request.rawStatus === 'COMPLETED' && request.paymentStatus === 'PAID')
  ), [requests]);
  const studentCount = new Set(requests.map((request) => request.studentId)).size;

  const acceptRequest = async (requestId) => {
    try {
      const request = requests.find(item => item.id === requestId);
      const locationFix = request?.mode === 'Offline'
        ? await getCurrentLocationFix()
        : null;
      await api.post(
        `/appointments/${requestId}/accept`,
        locationFix ? { locationFix } : undefined
      );
      await loadDashboard();
      setNotice('Appointment request accepted.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to accept the appointment request.'));
    }
  };

  const rejectRequest = async (requestId) => {
    try {
      await api.post(`/appointments/${requestId}/reject`);
      await loadDashboard();
      setNotice('Appointment request rejected.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to reject the appointment request.'));
    }
  };

  const toggleAcceptingRequests = async () => {
    try {
      const acceptingRequests = !tutorProfile?.acceptingRequests;
      await api.patch('/tutors/profile/accepting-requests', { acceptingRequests });
      await loadDashboard();
      setNotice(acceptingRequests
        ? 'You are online and can now receive student requests.'
        : 'You are offline and will not receive new student requests.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to change your request availability.'));
    }
  };

  const acceptTeachingRequest = async (requirementId) => {
    try {
      const requirement = openRequirements.find(
        item => String(item._id) === String(requirementId)
      );
      const offlineOnly = requirement?.teachingMode === 'OFFLINE' ||
        (requirement?.teachingMode === 'EITHER' &&
          tutorProfile?.teachingModes?.includes('OFFLINE') &&
          !tutorProfile?.teachingModes?.includes('ONLINE'));
      const locationFix = offlineOnly ? await getCurrentLocationFix() : null;
      await api.post(
        `/requirements/${requirementId}/accept`,
        locationFix ? { locationFix } : undefined
      );
      await loadDashboard();
      setNotice('You accepted the teaching request. The student has been notified.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to accept this teaching request.'));
      await loadDashboard();
    }
  };

  const formatDate = (date) =>
    new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });

  return (
    <TutorLayout>
      <div className="tutor-dashboard-page">
        <div className="tutor-dashboard-heading">
          <div>
            <span className="tutor-dashboard-eyebrow">
              {tutorProfile?.applicationStatus === 'APPROVED'
                ? 'TUTOR WORKSPACE'
                : tutorProfile?.applicationStatus === 'REMOVED'
                  ? 'TUTOR ACCESS'
                  : 'TUTOR APPLICATION'}
            </span>
            <h1>
              {tutorProfile?.applicationStatus === 'APPROVED'
                ? 'Welcome back, Tutor!'
                : tutorProfile?.applicationStatus === 'REMOVED'
                  ? 'Tutor access removed'
                : tutorProfile?.applicationStatus === 'REJECTED'
                  ? 'Application decision'
                  : 'Your tutor application'}
            </h1>
            <p>
              {tutorProfile?.applicationStatus === 'APPROVED'
                ? 'Manage your teaching sessions and student requests.'
                : tutorProfile?.applicationStatus === 'REMOVED'
                  ? 'Your tutor profile is no longer active on TutorRush.'
                : tutorProfile?.applicationStatus === 'REJECTED'
                  ? 'Your tutor application was not approved.'
                : 'Application updates and interview details will appear here.'}
            </p>
          </div>

          {tutorProfile?.applicationStatus === 'APPROVED' &&
            tutorProfile?.profileStatus === 'ACTIVE' && (
              <button
                type="button"
                className="btn btn-primary tutor-dashboard-primary-action"
                onClick={toggleAcceptingRequests}
                disabled={loading || (
                  tutorProfile?.isCommitted && !tutorProfile?.acceptingRequests
                )}
              >
                <Power size={18} />
                {tutorProfile.isCommitted && !tutorProfile.acceptingRequests
                  ? 'Active appointment'
                  : tutorProfile.acceptingRequests ? 'Go offline' : 'Go online'}
              </button>
            )}
        </div>

        {notice && (
          <div className="tutor-dashboard-notice" role="status">
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')}>
              Dismiss
            </button>
          </div>
        )}
        {error && <div className="tutor-dashboard-notice" role="alert">{error}</div>}
        {loading && <div className="tutor-dashboard-notice" role="status">Loading dashboard...</div>}

        {tutorProfile?.applicationStatus === 'APPROVED' &&
          upcomingSessions.some((session) =>
            session.mode === 'Offline' &&
            ['ACCEPTED', 'CONFIRMED', 'IN_PROGRESS'].includes(session.rawStatus)
          ) && (
            <section className="tutor-dashboard-location-banners" aria-label="Live session locations">
              {upcomingSessions
                .filter((session) =>
                  session.mode === 'Offline' &&
                  ['ACCEPTED', 'CONFIRMED', 'IN_PROGRESS'].includes(session.rawStatus)
                )
                .map((session) => (
                  <Suspense key={session.id} fallback={<p>Loading live location...</p>}>
                    <LiveLocationPanel
                      appointmentId={session.id}
                      otherParticipantLabel="Student"
                      studentCoordinates={session.locationCoordinates}
                    />
                  </Suspense>
                ))}
            </section>
          )}

        {tutorProfile?.applicationStatus !== 'APPROVED' ? (
          <section
            className={`card tutor-application-progress ${
              tutorProfile?.applicationStatus === 'REJECTED'
                ? 'tutor-application-progress-rejected'
                : tutorProfile?.applicationStatus === 'REMOVED'
                  ? 'tutor-application-progress-removed'
                  : ''
            }`}
          >
            <div className="tutor-dashboard-section-heading">
              <div>
                <h2>
                  {tutorProfile?.applicationStatus === 'INTERVIEW_SCHEDULED'
                    ? 'Your interview is scheduled'
                    : tutorProfile?.applicationStatus === 'SUBMITTED'
                      ? 'Application under review'
                      : tutorProfile?.applicationStatus === 'INTERVIEW_COMPLETED'
                        ? 'Interview completed'
                      : tutorProfile?.applicationStatus === 'REJECTED'
                        ? 'Application rejected'
                        : tutorProfile?.applicationStatus === 'REMOVED'
                          ? 'Tutor access removed'
                        : 'Become an active TutorRush tutor'}
                </h2>
                <p>
                  {tutorProfile?.applicationStatus === 'INTERVIEW_SCHEDULED'
                    ? 'Join the online interview at the scheduled time using your secure link.'
                    : tutorProfile?.applicationStatus === 'SUBMITTED'
                      ? 'The admin team is reviewing your teaching subjects and qualification documents.'
                      : tutorProfile?.applicationStatus === 'INTERVIEW_COMPLETED'
                        ? 'Your interview is complete. The admin team will send you a final application decision.'
                      : tutorProfile?.applicationStatus === 'REJECTED'
                        ? 'Your application was not approved. Tutor features are unavailable and this application cannot be resubmitted.'
                        : tutorProfile?.applicationStatus === 'REMOVED'
                          ? 'Your tutor profile and ability to receive new student requests have been disabled.'
                        : 'Complete your profile, then submit your teaching subjects and qualification documents for review.'}
                </p>
              </div>
            </div>
            {tutorProfile?.applicationStatus === 'INTERVIEW_SCHEDULED' && tutorProfile.interview?.scheduledAt && (
              <div className="tutor-interview-details">
                <strong>{new Date(tutorProfile.interview.scheduledAt).toLocaleString()}</strong>
                <a href={tutorProfile.interview.meetingUrl} target="_blank" rel="noreferrer">
                  <Video size={16} /> Join online interview
                </a>
              </div>
            )}
            {tutorProfile?.applicationStatus === 'REJECTED' && tutorProfile.rejectionReason && (
              <p className="tutor-rejection-reason">{tutorProfile.rejectionReason}</p>
            )}
            {tutorProfile?.applicationStatus === 'REMOVED' && (
              <p className="tutor-removal-reason">
                <strong>Reason from TutorRush:</strong>{' '}
                {tutorProfile.removalReason || 'Please contact TutorRush support for more information.'}
              </p>
            )}
            {tutorProfile?.applicationStatus === 'DRAFT' && (
              <div className="tutor-application-actions">
                <Link to="/tutor/application" className="btn btn-primary">
                  Complete tutor application <ArrowRight size={16} />
                </Link>
              </div>
            )}
          </section>
        ) : (
        <>
        <section className="card tutor-availability-status" aria-live="polite">
          <div>
            <strong>{tutorProfile?.acceptingRequests ? 'You are online' : 'You are offline'}</strong>
            <p>
              {tutorProfile?.acceptingRequests
                ? 'You can receive requests for your approved subjects. Go offline any time.'
                : 'Go online whenever you are free to receive teaching requests.'}
            </p>
          </div>
          <button
            type="button"
            className={`btn ${tutorProfile?.acceptingRequests ? 'btn-outline' : 'btn-primary'}`}
            onClick={toggleAcceptingRequests}
            disabled={loading}
          >
            <Power size={17} />
            {tutorProfile?.acceptingRequests ? 'End session' : 'Start accepting requests'}
          </button>
        </section>

        {tutorProfile?.acceptingRequests && (
          <section className="card tutor-dashboard-section">
            <div className="tutor-dashboard-section-heading">
              <div>
                <h2>Available teaching requests</h2>
                <p>These requests match your approved subjects, teaching mode, location, and rate.</p>
              </div>
              <span className="tutor-pending-count">{openRequirements.length} available</span>
            </div>
            <div className="tutor-request-list">
              {openRequirements.map((requirement) => (
                <article className="tutor-request-card" key={requirement._id}>
                  <div className="tutor-request-avatar">
                    {(requirement.studentId?.userId?.name || 'S').charAt(0)}
                  </div>
                  <div className="tutor-request-content">
                    <div className="tutor-request-title">
                      <h3>{requirement.subjectId?.name} · {requirement.topic}</h3>
                      <span className="tutor-request-status tutor-request-status-pending">
                        ₹{Math.round(requirement.estimatedAmountPaise / 100)}
                      </span>
                    </div>
                    <p>{requirement.description || 'Student needs help with this topic.'}</p>
                    {(requirement.teachingMode === 'OFFLINE' ||
                      (requirement.teachingMode === 'EITHER' &&
                        tutorProfile?.teachingModes?.includes('OFFLINE') &&
                        !tutorProfile?.teachingModes?.includes('ONLINE'))) && (
                        <p>
                          Accepting this in-person request checks your current GPS
                          location and asks your browser for permission.
                        </p>
                    )}
                    <div className="tutor-request-meta">
                      <span><Clock size={14} />{new Date(requirement.startAt).toLocaleString()}</span>
                      <span>{requirement.durationMinutes} minutes</span>
                      <span>{requirement.teachingMode}</span>
                    </div>
                    <div className="tutor-request-actions">
                      <button
                        type="button"
                        className="tutor-accept-button"
                        onClick={() => acceptTeachingRequest(requirement._id)}
                      >
                        <CheckCircle2 size={16} />
                        Accept request
                      </button>
                    </div>
                  </div>
                </article>
              ))}
              {!openRequirements.length && (
                <div className="tutor-dashboard-empty">No matching requests right now. New orders will appear here.</div>
              )}
            </div>
          </section>
        )}

        <section className="tutor-dashboard-stats">
          <div className="card tutor-stat-card">
            <div className="tutor-stat-icon tutor-stat-purple">
              <CalendarDays size={23} />
            </div>
            <div>
              <span>Total sessions</span>
              <strong>{requests.length}</strong>
              <small>Appointment records</small>
            </div>
          </div>

          <div className="card tutor-stat-card">
            <div className="tutor-stat-icon tutor-stat-green">
              <Users size={23} />
            </div>
            <div>
              <span>Students taught</span>
              <strong>{studentCount}</strong>
              <small>Unique students</small>
            </div>
          </div>

          <div className="card tutor-stat-card">
            <div className="tutor-stat-icon tutor-stat-orange">
              <IndianRupee size={23} />
            </div>
            <div>
              <span>Pending requests</span>
              <strong>{pendingCount}</strong>
              <small>Awaiting your response</small>
            </div>
          </div>

          <div className="card tutor-stat-card">
            <div className="tutor-stat-icon tutor-stat-blue">
              <Star size={23} />
            </div>
            <div>
              <span>Average rating</span>
              <strong>{Number(tutorProfile?.ratingAverage || 0).toFixed(1)} / 5</strong>
              <small>{tutorProfile?.reviewCount || 0} student reviews</small>
            </div>
          </div>
        </section>

        <section className="tutor-dashboard-main-grid">
          <div className="card tutor-dashboard-section">
            <div className="tutor-dashboard-section-heading">
              <div>
                <h2>Appointment requests</h2>
                <p>Review requests from students.</p>
              </div>

              <span className="tutor-pending-count">
                {pendingCount} pending
              </span>
            </div>

            <div className="tutor-request-list">
              {requests.map((request) => (
                <article className="tutor-request-card" key={request.id}>
                  <div className="tutor-request-avatar">
                    {request.studentName.charAt(0)}
                  </div>

                  <div className="tutor-request-content">
                    <div className="tutor-request-title">
                      <h3>{request.studentName}</h3>
                      <span
                        className={`tutor-request-status tutor-request-status-${request.status.toLowerCase()}`}
                      >
                        {request.status}
                      </span>
                    </div>

                    <p>
                      {request.subject} · {request.topic}
                    </p>

                    <div className="tutor-request-meta">
                      <span>
                        <CalendarDays size={14} />
                        {formatDate(request.date)}
                      </span>
                      <span>
                        <Clock size={14} />
                        {request.time}
                      </span>
                      <span>
                        {request.mode === 'Online' ? (
                          <Video size={14} />
                        ) : (
                          <MapPin size={14} />
                        )}
                        {request.mode}
                      </span>
                    </div>

                    {request.mode === 'Offline' && request.status === 'Pending' && (
                      <p>
                        Accepting this in-person appointment checks your current GPS
                        location and asks your browser for permission.
                      </p>
                    )}
                    {request.status === 'Pending' && (
                      <div className="tutor-request-actions">
                        <button
                          type="button"
                          className="tutor-accept-button"
                          onClick={() => acceptRequest(request.id)}
                        >
                          <CheckCircle2 size={16} />
                          Accept
                        </button>

                        <button
                          type="button"
                          className="tutor-reject-button"
                          onClick={() => rejectRequest(request.id)}
                        >
                          <XCircle size={16} />
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              ))}

              {requests.length === 0 && (
                <div className="tutor-dashboard-empty">
                  No appointment requests available.
                </div>
              )}
            </div>

            <Link
              to="/tutor/appointments"
              className="tutor-dashboard-view-all"
            >
              View all requests <ArrowRight size={16} />
            </Link>
          </div>

          <div className="tutor-dashboard-right-column">
            <div className="card tutor-dashboard-section">
              <div className="tutor-dashboard-section-heading">
                <div>
                  <h2>Upcoming sessions</h2>
                  <p>Your scheduled classes.</p>
                </div>
              </div>

              <div className="tutor-upcoming-list">
                {upcomingSessions.map((session) => (
                  <article
                    className="tutor-upcoming-session"
                    key={session.id}
                  >
                    <div className="tutor-session-date-icon">
                      <CalendarDays size={20} />
                    </div>

                    <div className="tutor-session-content">
                      <h3>{session.studentName}</h3>
                      <p>{session.topic}</p>
                      <span>
                        {formatDate(session.date)} · {session.time}
                      </span>
                      <small>
                        {session.mode === 'Online' ? (
                          <Video size={13} />
                        ) : (
                          <MapPin size={13} />
                        )}
                        {session.mode}
                      </small>
                      <Suspense fallback={<p>Loading session actions...</p>}>
                        <SessionLifecyclePanel
                          appointment={{ ...session, _id: session.id }}
                          role="tutor"
                          onAppointmentChanged={update => {
                            setRequests(current => current.map(request =>
                              request.id === session.id
                                ? {
                                  ...request,
                                  rawStatus: update.status ?? request.rawStatus,
                                  paymentStatus: update.paymentStatus ?? request.paymentStatus,
                                  sessionId: update.sessionId ?? request.sessionId,
                                  status: update.status === 'SESSION_COMPLETED'
                                    ? 'Payment due'
                                    : update.status === 'COMPLETED' &&
                                        (update.paymentStatus ?? request.paymentStatus) !== 'PAID'
                                      ? 'Payment due'
                                      : update.status === 'COMPLETED'
                                        ? 'Completed'
                                        : update.status === 'IN_PROGRESS'
                                          ? 'In progress'
                                          : request.status,
                                }
                                : request
                            ));
                          }}
                        />
                      </Suspense>
                    </div>
                  </article>
                ))}
              </div>
            </div>

            <div className="card tutor-profile-completion">
              <div className="tutor-profile-completion-icon">
                <GraduationCap size={25} />
              </div>
              <h2>Keep your profile current</h2>
              <p>
                Update your tutor profile and availability for students.
              </p>

              <div className="tutor-profile-progress">
                <div className="tutor-profile-progress-track">
                  <div className="tutor-profile-progress-fill" />
                </div>
                <span>Manage profile</span>
              </div>

              <Link
                to="/tutor/profile"
                className="btn btn-outline tutor-complete-profile-button"
              >
                Edit profile <ArrowRight size={16} />
              </Link>
            </div>
          </div>
        </section>
        </>
        )}

      </div>
    </TutorLayout>
  );
}

export default TutorDashboard;
