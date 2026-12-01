import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  GraduationCap,
  Clock,
  IndianRupee,
  MapPin,
  Video,
  CalendarDays,
  CheckCircle,
  ArrowLeft,
  Send,
  Lightbulb,
  FileText,
} from 'lucide-react';

import StudentLayout from '../../layouts/StudentLayout.jsx';
import { api, errorMessage } from '../../services/api.js';
import { getCurrentLocationFix } from '../../services/location.js';
import LocationPicker from '../../components/LocationPicker.jsx';
const LocationMap = lazy(() => import('../../components/LocationMap.jsx'));

const initialForm = {
  subject: '',
  topic: '',
  description: '',
  difficulty: 'Intermediate',
  classMode: 'Online',
  preferredDate: '',
  preferredTime: '',
  duration: '60',
  budget: '300',
  location: '',
};

function CreateRequirement() {
  const [form, setForm] = useState(initialForm);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');
  const [subjects, setSubjects] = useState([]);
  const [saving, setSaving] = useState(false);
  const [createdRequirement, setCreatedRequirement] = useState(null);
  const [matches, setMatches] = useState([]);
  const [studentCoordinates, setStudentCoordinates] = useState(null);
  const [locationFix, setLocationFix] = useState(null);
  const [etaAvailable, setEtaAvailable] = useState(false);
  const [loadingMatches, setLoadingMatches] = useState(false);
  const [matchesError, setMatchesError] = useState('');
  const [appointmentRequest, setAppointmentRequest] = useState(null);
  const [requestingTutorId, setRequestingTutorId] = useState('');
  const [appointmentError, setAppointmentError] = useState('');
  const updateLocationAddress = useCallback((location) => {
    setForm(previous => ({ ...previous, location }));
    setSubmitted(false);
    setError('');
  }, []);
  const now = new Date();
  now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
  const localDateTimeMin = now.toISOString().slice(0, 16);

  useEffect(() => {
    let active = true;
    api.get('/catalogue/subjects')
      .then(({ data }) => {
        if (active) setSubjects(data.subjects);
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load subjects.'));
      });
    return () => { active = false; };
  }, []);

  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
    if (name === 'location' || name === 'classMode') {
      setStudentCoordinates(null);
      setLocationFix(null);
    }

    setError('');
    setSubmitted(false);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    const requiresLocation = form.classMode !== 'Online';
    if (requiresLocation && !form.location.trim()) {
      setError('Enter your city so we can recommend nearby tutors.');
      return;
    }
    if (
      requiresLocation &&
      (!studentCoordinates ||
        !locationFix ||
        Date.now() - new Date(locationFix.capturedAt).getTime() > 5 * 60_000)
    ) {
      setError('In-person tutoring requires a recent GPS fix. Retry location permission or choose Online.');
      return;
    }
    if (!form.preferredDate || !form.preferredTime) {
      setError('Choose the session date and start time so tutors can accept your request.');
      return;
    }

    setError('');
    setSaving(true);
    try {
      const startAt = new Date(`${form.preferredDate}T${form.preferredTime}`);
      if (startAt <= new Date()) {
        setError('Choose a future session start time.');
        return;
      }
      const preferredTimeSlots = [{
        startAt: startAt.toISOString(),
        endAt: new Date(startAt.getTime() + Number(form.duration) * 60_000).toISOString(),
      }];
      const { data } = await api.post('/requirements', {
        subjectId: form.subject,
        customTopic: form.topic.trim(),
        description: form.description.trim(),
        difficulty: form.difficulty.toUpperCase(),
        durationMinutes: Number(form.duration),
        budget: { maxAmountPaise: Math.round(Number(form.budget) * 100), currency: 'INR' },
        teachingMode: form.classMode.toUpperCase(),
        preferredTimeSlots,
        ...(requiresLocation ? {
          location: {
            city: form.location.trim(),
            coordinates: studentCoordinates,
          },
          locationCapturedAt: locationFix.capturedAt,
          locationAccuracyMeters: locationFix.accuracyMeters,
        } : {}),
      });
      setCreatedRequirement(data.requirement);
      setSubmitted(true);
      setLoadingMatches(true);
      try {
        const { data: matchData } = await api.get(
          `/requirements/${data.requirement._id}/matches`
        );
        setMatches(matchData.matches);
        setEtaAvailable(matchData.etaAvailable);
      } catch (matchError) {
        setMatchesError(errorMessage(matchError, 'Unable to load tutor recommendations.'));
      } finally {
        setLoadingMatches(false);
      }
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to create your learning requirement.'));
    } finally {
      setSaving(false);
    }
  };

  const handleTutorRequest = async (tutor) => {
    setRequestingTutorId(String(tutor._id));
    setAppointmentError('');
    try {
      const currentLocationFix = form.classMode === 'Offline'
        ? await getCurrentLocationFix()
        : null;
      const scheduledStart = new Date(
        `${form.preferredDate}T${form.preferredTime}`
      ).toISOString();
      const { data } = await api.post('/appointments', {
        tutorId: tutor._id,
        requirementId: createdRequirement._id,
        scheduledStart,
        teachingMode: form.classMode.toUpperCase(),
        ...(form.classMode === 'Offline'
          ? {
              location: {
                city: form.location.trim(),
                coordinates: currentLocationFix.coordinates,
              },
              locationCapturedAt: currentLocationFix.capturedAt,
              locationAccuracyMeters: currentLocationFix.accuracyMeters,
            }
          : {}),
      });
      setAppointmentRequest(data.appointment);
    } catch (requestError) {
      setAppointmentError(errorMessage(requestError, 'Unable to request this tutor.'));
    } finally {
      setRequestingTutorId('');
    }
  };

  const handleReset = () => {
    setForm(initialForm);
    setError('');
    setSubmitted(false);
    setCreatedRequirement(null);
    setMatches([]);
    setStudentCoordinates(null);
    setLocationFix(null);
    setEtaAvailable(false);
    setMatchesError('');
    setAppointmentRequest(null);
    setAppointmentError('');
  };

  if (submitted) {
    return (
      <StudentLayout>
        <div className="requirement-success-page">
          <div className="requirement-success-icon">
            <CheckCircle size={48} />
          </div>

          <span className="requirement-eyebrow">REQUIREMENT CREATED</span>

          <h1>Your learning requirement is ready!</h1>

          <p>
            Your request for <strong>{subjects.find((item) => item._id === form.subject)?.name}</strong> on{' '}
            <strong>{form.topic}</strong> is ready. Matching tutors have been notified, and you can also choose a tutor below to send a direct session request.
          </p>

          <div className="requirement-success-summary">
            <div>
              <span>Subject</span>
              <strong>{form.subject}</strong>
            </div>

            <div>
              <span>Topic</span>
              <strong>{form.topic}</strong>
            </div>

            <div>
              <span>Learning Mode</span>
              <strong>{form.classMode}</strong>
            </div>

            <div>
              <span>Difficulty</span>
              <strong>{form.difficulty}</strong>
            </div>

            <div>
              <span>Duration</span>
              <strong>{form.duration} minutes</strong>
            </div>

            <div>
              <span>Budget</span>
              <strong>₹{form.budget} per session</strong>
            </div>
          </div>

          <p className="requirement-success-note">
            Requirement ID: {createdRequirement?._id}
          </p>

          <section className="requirement-recommendations" aria-live="polite">
            <h2>Recommended tutors near you</h2>
            <p>
              Recommendations match your subject, topic, teaching mode, and budget.
              {form.classMode === 'Online'
                ? ' Travel distance is not used for online sessions.'
                : etaAvailable
                  ? ' Driving times are estimates without live traffic.'
                  : ' Distances are approximate; live driving times are not available.'}
            </p>
            {loadingMatches && <p role="status">Finding matching tutors...</p>}
            {matchesError && <div className="requirement-error-message" role="alert">{matchesError}</div>}
            {appointmentError && <div className="requirement-error-message" role="alert">{appointmentError}</div>}
            {form.classMode === 'Offline' &&
              studentCoordinates &&
              matches.length > 0 && (
              <Suspense fallback={<p>Loading map...</p>}>
                <LocationMap
                  studentCoordinates={studentCoordinates.coordinates}
                  tutors={matches}
                />
              </Suspense>
            )}
            {appointmentRequest ? (
              <p className="requirement-success-note" role="status">
                Your request was sent to {matches.find((tutor) => String(tutor._id) === String(appointmentRequest.tutorId))?.userId?.name || 'the selected tutor'}.
                You can track it in your appointments.
              </p>
            ) : !loadingMatches && !matchesError && matches.length === 0 ? (
              <p>No tutors currently match in your city. You can check your dashboard later as more tutors become available.</p>
            ) : (
              <div className="requirement-recommendation-list">
                {matches.map((tutor) => (
                  <article className="requirement-recommendation-card" key={tutor._id}>
                    <div>
                      <h3>{tutor.userId?.name || 'Verified tutor'}</h3>
                      <p>{tutor.experienceYears} years' experience · {tutor.location?.city || 'Location not listed'}</p>
                      <div className="requirement-approved-expertise">
                        {(tutor.expertise || []).map((item) => (
                          <p key={String(item.subjectId?._id || item.subjectId)}>
                            <strong>{item.subjectId?.name || 'Approved subject'}:</strong>{' '}
                            {[
                              ...(item.topicIds || []).map((topic) => topic.name),
                              ...(item.customTopics || []),
                            ].join(', ') || 'Topics not listed'}
                          </p>
                        ))}
                      </div>
                      {tutor.bio && <p className="requirement-tutor-bio">{tutor.bio}</p>}
                      <p>
                        {tutor.ratingAverage?.toFixed?.(1) || 'New'} rating
                        {' · '}
                        ₹{(tutor.estimatedAmountPaise / 100).toFixed(0)} per session
                      </p>
                      {form.classMode === 'Offline' && (
                        <p className="requirement-tutor-distance">
                          {etaAvailable && tutor.etaMinutes != null
                            ? `About ${tutor.etaMinutes} min driving${tutor.withinFifteenMinutes ? ' · within 15 min' : ' · over 15 min'}`
                            : tutor.distanceMeters != null
                              ? `About ${(tutor.distanceMeters / 1000).toFixed(1)} km straight-line`
                              : 'Distance not available'}
                        </p>
                      )}
                    </div>
                    <div className="requirement-tutor-actions">
                      <Link
                        to={`/student/tutors/${tutor._id}`}
                        className="btn btn-outline"
                      >
                        View approved profile
                      </Link>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => handleTutorRequest(tutor)}
                        disabled={Boolean(requestingTutorId)}
                      >
                        {requestingTutorId === String(tutor._id) ? 'Sending request...' : 'Request this tutor'}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          <div className="requirement-success-actions">
            <Link
              className="btn btn-primary"
              to="/student/appointments"
            >
              View My Appointments
            </Link>

            <button
              type="button"
              className="requirement-secondary-button"
              onClick={handleReset}
            >
              Create Another Requirement
            </button>
          </div>
        </div>
      </StudentLayout>
    );
  }

  return (
    <StudentLayout>
      <div className="requirement-page">
        <div className="requirement-page-header">
          <div>
            <Link
              to="/student/dashboard"
              className="requirement-back-link"
            >
              <ArrowLeft size={17} />
              Back to Dashboard
            </Link>

            <span className="requirement-eyebrow">
              PERSONALIZED LEARNING
            </span>

            <h1>What do you need help with?</h1>

            <p>
              Tell us what you want to learn, when you are available, and your budget.
              Available verified tutors can choose to accept your request.
            </p>
          </div>

          <div className="requirement-header-illustration">
            <GraduationCap size={65} strokeWidth={1.5} />
          </div>
        </div>

        <div className="requirement-layout">
          <section className="requirement-form-card">
            <div className="requirement-form-title">
              <div className="requirement-title-icon">
                <FileText size={23} />
              </div>

              <div>
                <h2>Learning Requirement</h2>
                <p>Complete the details below.</p>
              </div>
            </div>

            {error && (
              <div className="requirement-error-message">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit}>
              <div className="requirement-form-grid">
                <div className="form-group">
                  <label htmlFor="subject">
                    Subject <span>*</span>
                  </label>

                  <select
                    id="subject"
                    name="subject"
                    value={form.subject}
                    onChange={handleChange}
                    disabled={!subjects.length}
                    required
                  >
                    <option value="">Select a subject</option>
                    {subjects.map((subject) => (
                      <option key={subject._id} value={subject._id}>{subject.name}</option>
                    ))}
                  </select>
                  {!subjects.length && !error && (
                    <span className="tutor-field-help" role="status">
                      No active subjects are available. Ask an administrator to seed or add catalogue subjects.
                    </span>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="topic">
                    Topic Name <span>*</span>
                  </label>

                  <input
                    id="topic"
                    name="topic"
                    type="text"
                    placeholder="e.g. Data Structures, Calculus"
                    value={form.topic}
                    onChange={handleChange}
                    maxLength={100}
                    required
                  />
                </div>

                <div className="form-group requirement-full-width">
                  <label htmlFor="description">
                    Describe Your Problem
                  </label>

                  <textarea
                    id="description"
                    name="description"
                    rows={4}
                    placeholder="Explain what you find difficult or what you want the tutor to teach..."
                    value={form.description}
                    onChange={handleChange}
                    maxLength={1000}
                  />

                  <small>
                    {form.description.length}/1000 characters
                  </small>
                </div>

                <div className="form-group">
                  <label htmlFor="difficulty">
                    Difficulty Level <span>*</span>
                  </label>

                  <select
                    id="difficulty"
                    name="difficulty"
                    value={form.difficulty}
                    onChange={handleChange}
                    required
                  >
                    <option value="Beginner">Beginner</option>
                    <option value="Intermediate">Intermediate</option>
                    <option value="Advanced">Advanced</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="duration">
                    Session Duration <span>*</span>
                  </label>

                  <select
                    id="duration"
                    name="duration"
                    value={form.duration}
                    onChange={handleChange}
                    required
                  >
                    <option value="30">30 minutes</option>
                    <option value="45">45 minutes</option>
                    <option value="60">60 minutes</option>
                    <option value="90">90 minutes</option>
                    <option value="120">120 minutes</option>
                  </select>
                </div>
              </div>

              <div className="requirement-section-divider" />

              <div className="requirement-subsection-heading">
                <div className="requirement-title-icon">
                  <Video size={22} />
                </div>

                <div>
                  <h2>Class Preferences</h2>
                  <p>Choose how and when you want to learn.</p>
                </div>
              </div>

              <div className="requirement-mode-options">
                <label
                  className={`requirement-mode-card ${
                    form.classMode === 'Online' ? 'selected' : ''
                  }`}
                >
                  <input
                    type="radio"
                    name="classMode"
                    value="Online"
                    checked={form.classMode === 'Online'}
                    onChange={handleChange}
                  />

                  <div className="requirement-mode-icon online">
                    <Video size={24} />
                  </div>

                  <div>
                    <strong>Online Class</strong>
                    <span>Learn through video calls.</span>
                  </div>

                  <span className="requirement-mode-check">
                    {form.classMode === 'Online' && (
                      <CheckCircle size={19} />
                    )}
                  </span>
                </label>

                <label
                  className={`requirement-mode-card ${
                    form.classMode === 'Offline' ? 'selected' : ''
                  }`}
                >
                  <input
                    type="radio"
                    name="classMode"
                    value="Offline"
                    checked={form.classMode === 'Offline'}
                    onChange={handleChange}
                  />

                  <div className="requirement-mode-icon offline">
                    <MapPin size={24} />
                  </div>

                  <div>
                    <strong>Offline Class</strong>
                    <span>Meet your tutor in person.</span>
                  </div>

                  <span className="requirement-mode-check">
                    {form.classMode === 'Offline' && (
                      <CheckCircle size={19} />
                    )}
                  </span>
                </label>
              </div>

              {form.classMode !== 'Online' && (
                <div className="form-group requirement-location-field">
                  <p>
                    Offline tutoring needs your current device location to confirm
                    the meeting destination and find nearby tutors. Your browser
                    will ask only after you click the location button. If permission
                    is denied or unavailable, retry in browser site settings or
                    choose Online.
                  </p>
                  <LocationPicker
                    value={form.location}
                    coordinates={studentCoordinates}
                    onAddressChange={updateLocationAddress}
                    onCoordinatesChange={setStudentCoordinates}
                    onGpsFixChange={setLocationFix}
                    autoDetect={false}
                    requireGps
                    label="Your in-person tutoring location"
                  />
                </div>
              )}

              <div className="requirement-form-grid requirement-schedule-grid">
                <div className="form-group">
                  <label htmlFor="preferredDate">
                    <CalendarDays size={15} />
                    Preferred Date <span>*</span>
                  </label>

                  <input
                    id="preferredDate"
                    name="preferredDate"
                    type="date"
                    min={localDateTimeMin.slice(0, 10)}
                    value={form.preferredDate}
                    onChange={handleChange}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="preferredTime">
                    <Clock size={15} />
                    Session Start Time <span>*</span>
                  </label>

                  <input
                    id="preferredTime"
                    name="preferredTime"
                    type="time"
                    min={form.preferredDate === localDateTimeMin.slice(0, 10)
                      ? localDateTimeMin.slice(11, 16)
                      : undefined}
                    value={form.preferredTime}
                    onChange={handleChange}
                    required
                  />
                  <small>The requested session will use your selected duration.</small>
                </div>

                <div className="form-group requirement-full-width">
                  <label htmlFor="budget">
                    <IndianRupee size={15} />
                    Maximum Budget per Session <span>*</span>
                  </label>

                  <div className="requirement-budget-input">
                    <span>₹</span>

                    <input
                      id="budget"
                      name="budget"
                      type="number"
                      min="50"
                      max="10000"
                      step="50"
                      value={form.budget}
                      onChange={handleChange}
                      required
                    />
                  </div>

                  <small>
                    Set the maximum you are willing to pay for the full session.
                  </small>
                </div>
              </div>

              <div className="requirement-form-actions">
                <button
                  type="button"
                  className="requirement-secondary-button"
                  onClick={handleReset}
                >
                  Reset Form
                </button>

                <button
                  type="submit"
                  className="btn btn-primary requirement-submit-button"
                  disabled={saving || subjects.length === 0}
                >
                  <Send size={17} />
                  {saving ? 'Submitting...' : 'Submit Requirement'}
                </button>
              </div>
            </form>
          </section>

          <aside className="requirement-help-card">
            <div className="requirement-help-icon">
              <Lightbulb size={28} />
            </div>

            <h2>How it works</h2>

            <p>
              Follow these simple steps to find the right tutor for your
              learning needs.
            </p>

            <div className="requirement-help-step">
              <span>1</span>
              <div>
                <strong>Describe your topic</strong>
                <p>Tell us the subject and concept you need help with.</p>
              </div>
            </div>

            <div className="requirement-help-step">
              <span>2</span>
              <div>
                <strong>Set your preferences</strong>
                <p>Choose the class mode, timing, difficulty, and budget.</p>
              </div>
            </div>

            <div className="requirement-help-step">
              <span>3</span>
              <div>
                <strong>Explore suitable tutors</strong>
                <p>Review tutor profiles and choose one that suits you.</p>
              </div>
            </div>

            <div className="requirement-help-tip">
              <BookOpen size={19} />
              <p>
                <strong>Helpful tip</strong>
                <span>
                  Be specific about the topic you are struggling with so
                  tutors can better understand your needs.
                </span>
              </p>
            </div>
          </aside>
        </div>

      </div>
    </StudentLayout>
  );
}

export default CreateRequirement;