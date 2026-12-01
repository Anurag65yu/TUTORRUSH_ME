
import { useNavigate, useParams } from 'react-router-dom';
import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Star,
  MapPin,
  GraduationCap,
  BriefcaseBusiness,
  Clock,
  Video,
  CalendarDays,
  BookOpen,
  BadgeCheck
} from 'lucide-react';
import StudentLayout from '../../layouts/StudentLayout.jsx';
import { api, errorMessage } from '../../services/api.js';

function TutorProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [tutor, setTutor] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [appointmentFormOpen, setAppointmentFormOpen] = useState(false);
  const [requirements, setRequirements] = useState([]);
  const [requirementId, setRequirementId] = useState('');
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [teachingMode, setTeachingMode] = useState('');
  const [location, setLocation] = useState('');
  const [appointmentError, setAppointmentError] = useState('');
  const [appointmentNotice, setAppointmentNotice] = useState('');
  const [appointmentLoading, setAppointmentLoading] = useState(false);
  const [needsRequirement, setNeedsRequirement] = useState(false);

  useEffect(() => {
    let active = true;
    api.get(`/tutors/${id}`)
      .then(({ data }) => {
        if (!active) return;
        const profile = data.profile;
        const expertise = (profile.expertise || []).map((item) => ({
          subject: item.subjectId?.name || 'Approved subject',
          topics: [
            ...(item.topicIds || []).map((topic) => topic.name),
            ...(item.customTopics || []),
          ],
        }));
        setTutor({
          id: profile._id,
          name: profile.userId?.name || 'Tutor',
          subject: expertise.map((item) => item.subject).join(', ') || 'Subject expert',
          expertise,
          qualification: profile.qualifications?.[0]?.title || 'Not specified',
          experience: `${profile.experienceYears || 0} years`,
          rating: profile.ratingAverage,
          reviews: profile.reviewCount,
          hourlyRate: Math.round((profile.pricing?.hourlyRatePaise || 0) / 100),
          mode: (profile.teachingModes || []).map((mode) => mode === 'ONLINE' ? 'Online' : 'Offline'),
          location: [profile.location?.city, profile.location?.state].filter(Boolean).join(', '),
          bio: profile.bio,
        });
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load this tutor profile.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [id]);

  const openAppointmentForm = async () => {
    setAppointmentError('');
    setAppointmentNotice('');
    setNeedsRequirement(false);
    try {
      const { data } = await api.get('/requirements');
      const activeRequirements = data.requirements.filter((item) =>
        ['ACTIVE', 'MATCHED'].includes(item.status)
      );
      setRequirements(activeRequirements);
      if (activeRequirements.length) {
        const firstRequirement = activeRequirements[0];
        const eligibleModes = tutor.mode.filter((mode) =>
          firstRequirement.teachingMode === 'EITHER' ||
          firstRequirement.teachingMode === mode.toUpperCase()
        );
        setRequirementId(firstRequirement._id);
        setTeachingMode(eligibleModes[0]?.toUpperCase() || '');
        setLocation(tutor.location.split(',')[0] || '');
        setAppointmentFormOpen(true);
      } else {
        setAppointmentError('Create an active learning requirement before requesting a session.');
        setNeedsRequirement(true);
      }
    } catch (requestError) {
      setAppointmentError(errorMessage(requestError, 'Unable to load your learning requirements.'));
    }
  };

  const handleAppointmentSubmit = async (event) => {
    event.preventDefault();
    setAppointmentLoading(true);
    setAppointmentError('');
    try {
      await api.post('/appointments', {
        tutorId: tutor.id,
        requirementId,
        scheduledStart: new Date(`${scheduledDate}T${scheduledTime}`).toISOString(),
        teachingMode,
        ...(teachingMode === 'OFFLINE' ? { location: { city: location.trim() } } : {}),
      });
      setAppointmentNotice('Your appointment request has been sent to the tutor.');
      setAppointmentFormOpen(false);
    } catch (requestError) {
      setAppointmentError(errorMessage(requestError, 'Unable to send your appointment request.'));
    } finally {
      setAppointmentLoading(false);
    }
  };

  if (loading) {
    return <StudentLayout><div className="tutor-profile-page">Loading tutor profile...</div></StudentLayout>;
  }
  if (error || !tutor) {
    return <StudentLayout><div className="tutor-profile-page" role="alert">{error || 'Tutor profile not found.'}</div></StudentLayout>;
  }

  return (
    <StudentLayout>
      <div className="tutor-profile-page">
        <button
          className="back-button"
          type="button"
          onClick={() => navigate(-1)}
        >
          <ArrowLeft size={18} />
          Back to tutors
        </button>

        <section className="tutor-profile-header card">
          <div className="tutor-profile-avatar">
            {tutor.name?.charAt(0)?.toUpperCase() || 'T'}
          </div>

          <div className="tutor-profile-heading">
            <div className="tutor-name-line">
              <h1>{tutor.name}</h1>
              <BadgeCheck size={21} className="verified-icon" />
            </div>

            <p className="tutor-profile-subtitle">{tutor.subject} Tutor</p>

            <div className="tutor-profile-rating">
              <Star size={17} fill="currentColor" />
              <strong>{tutor.rating ?? 'New'}</strong>
              <span>({tutor.reviews ?? 0} reviews)</span>
            </div>

            <p className="tutor-profile-location">
              <MapPin size={17} />
              {tutor.location || 'Location not specified'}
            </p>
          </div>

          <div className="tutor-profile-price">
            <span>Starting from</span>
            <strong>₹{tutor.hourlyRate}</strong>
            <span>per hour</span>
          </div>
        </section>

        <div className="tutor-profile-grid">
          <div className="tutor-profile-main">
            <section className="card tutor-detail-card">
              <h2>About the tutor</h2>
              <p>
                {tutor.bio ||
                  `${tutor.name} helps students understand ${tutor.subject} through clear explanations and topic-focused learning sessions.`}
              </p>
            </section>

            <section className="card tutor-detail-card">
              <h2>Teaching details</h2>

              <div className="tutor-detail-list">
                <div className="tutor-detail-item">
                  <GraduationCap size={21} />
                  <div>
                    <span>Qualification</span>
                    <strong>{tutor.qualification || 'Not specified'}</strong>
                  </div>
                </div>

                <div className="tutor-detail-item">
                  <BriefcaseBusiness size={21} />
                  <div>
                    <span>Teaching experience</span>
                    <strong>{tutor.experience || 'Not specified'}</strong>
                  </div>
                </div>

                <div className="tutor-detail-item">
                  <Clock size={21} />
                  <div>
                    <span>Class duration</span>
                    <strong>Flexible session duration</strong>
                  </div>
                </div>

                <div className="tutor-detail-item">
                  <BookOpen size={21} />
                  <div>
                    <span>Subject</span>
                    <strong>{tutor.subject}</strong>
                  </div>
                </div>
              </div>
            </section>

            <section className="card tutor-detail-card">
              <h2>Approved subjects &amp; topics</h2>
              <div className="tutor-approved-expertise">
                {tutor.expertise.length ? tutor.expertise.map((item) => (
                  <div className="tutor-approved-expertise-group" key={item.subject}>
                    <strong>{item.subject}</strong>
                    <div className="tutor-topic-list">
                      {(item.topics.length ? item.topics : ['Topics not listed']).map((topic) => (
                        <span className="tutor-topic-tag" key={topic}>
                          {topic}
                        </span>
                      ))}
                    </div>
                  </div>
                )) : (
                  <div className="tutor-topic-list">
                    <span className="tutor-topic-tag">No approved subjects listed</span>
                  </div>
                )}
              </div>
            </section>

          </div>

          <aside className="tutor-profile-sidebar">
            <section className="card tutor-appointment-card">
              <h2>Learn with {tutor.name?.split(' ')[0]}</h2>
              <p>Choose a time and send a appointment request.</p>

              <div className="tutor-mode-info">
                {tutor.mode === 'Online' ? (
                  <Video size={19} />
                ) : (
                  <MapPin size={19} />
                )}
                <div>
                  <span>Teaching mode</span>
                  <strong>
                    {Array.isArray(tutor.mode)
                    ? tutor.mode.join(' / ')
                    : tutor.mode || 'Online / Offline'}
                  </strong>
                </div>
              </div>

              <button
                className="btn btn-primary tutor-action-button"
                type="button"
                onClick={openAppointmentForm}
              >
                <CalendarDays size={18} />
                Request a session
              </button>

              {appointmentError && <div className="profile-notice" role="alert">{appointmentError}</div>}
              {needsRequirement && (
                <button
                  className="btn btn-outline tutor-action-button"
                  type="button"
                  onClick={() => navigate('/student/requirements/new')}
                >
                  Create a learning requirement
                </button>
              )}
              {appointmentNotice && (
                <div className="profile-notice" role="status">
                  {appointmentNotice} <button type="button" onClick={() => navigate('/student/appointments')}>View appointments</button>
                </div>
              )}
              {appointmentFormOpen && (
                <form className="tutor-session-request-form" onSubmit={handleAppointmentSubmit}>
                  <div className="form-group">
                    <label htmlFor="appointment-requirement">Learning requirement</label>
                    <select
                      id="appointment-requirement"
                      value={requirementId}
                      onChange={(event) => {
                        const nextId = event.target.value;
                        const nextRequirement = requirements.find((item) => item._id === nextId);
                        const eligibleModes = tutor.mode.filter((mode) =>
                          nextRequirement?.teachingMode === 'EITHER' ||
                          nextRequirement?.teachingMode === mode.toUpperCase()
                        );
                        setRequirementId(nextId);
                        setTeachingMode(eligibleModes[0]?.toUpperCase() || '');
                      }}
                      required
                    >
                      {requirements.map((item) => (
                        <option key={item._id} value={item._id}>
                          {item.customTopic || 'Learning request'}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label htmlFor="appointment-date">Date</label>
                    <input id="appointment-date" type="date" value={scheduledDate} onChange={(event) => setScheduledDate(event.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label htmlFor="appointment-time">Start time</label>
                    <input id="appointment-time" type="time" value={scheduledTime} onChange={(event) => setScheduledTime(event.target.value)} required />
                  </div>
                  <div className="form-group">
                    <label htmlFor="appointment-mode">Teaching mode</label>
                    <select id="appointment-mode" value={teachingMode} onChange={(event) => setTeachingMode(event.target.value)} required>
                      {tutor.mode.filter((mode) => {
                        const requirement = requirements.find((item) => item._id === requirementId);
                        return requirement?.teachingMode === 'EITHER' ||
                          requirement?.teachingMode === mode.toUpperCase();
                      }).map((mode) => (
                        <option key={mode} value={mode.toUpperCase()}>{mode}</option>
                      ))}
                    </select>
                  </div>
                  {teachingMode === 'OFFLINE' && (
                    <div className="form-group">
                      <label htmlFor="appointment-location">Meeting city</label>
                      <input id="appointment-location" value={location} onChange={(event) => setLocation(event.target.value)} required />
                    </div>
                  )}
                  <button className="btn btn-primary tutor-action-button" type="submit" disabled={appointmentLoading}>
                    {appointmentLoading ? 'Sending...' : 'Send appointment request'}
                  </button>
                </form>
              )}
            </section>
          </aside>
        </div>
      </div>
    </StudentLayout>
  );
}

export default TutorProfile;
