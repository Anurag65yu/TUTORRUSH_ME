
import { useCallback, useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UserRound,
  GraduationCap,
  MapPin,
  Save,
  CheckCircle2,
  Pencil,
  RotateCcw,
} from 'lucide-react';
import TutorLayout from '../../layouts/TutorLayout.jsx';
import Qualifications from './Qualifications.jsx';
import DeleteAccountButton from '../../components/DeleteAccountButton.jsx';
import ChangePasswordForm from '../../components/ChangePasswordForm.jsx';
import AuthContext from '../../context/AuthContext.jsx';
import { api, clearSession, errorMessage } from '../../services/api.js';
import ProfileAvatar from '../../components/ProfileAvatar.jsx';

const initialProfile = {
  fullName: '',
  email: '',
  phone: '',
  experience: '',
  teachingMode: 'Both',
  location: '',
  locationCoordinates: null,
  bio: ''
};

function TutorProfileForm({ applicationMode = false }) {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();
  const [profile, setProfile] = useState(initialProfile);
  const [savedProfile, setSavedProfile] = useState(initialProfile);
  const [errors, setErrors] = useState({});
  const [notice, setNotice] = useState('');
  const [profileLocked, setProfileLocked] = useState(false);
  const [applicationApproved, setApplicationApproved] = useState(false);
  const [verifiedExpertise, setVerifiedExpertise] = useState([]);
  const [profileComplete, setProfileComplete] = useState(false);
  const [applicationSubmitHandler, setApplicationSubmitHandler] = useState(null);
  const [applicationSubmitting, setApplicationSubmitting] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const registerApplicationSubmit = useCallback(
    (handler) => setApplicationSubmitHandler(() => handler),
    []
  );
  const handleFinalApplicationSubmit = async () => {
    if (!applicationSubmitHandler) return;
    setApplicationSubmitting(true);
    try {
      await applicationSubmitHandler();
    } finally {
      setApplicationSubmitting(false);
    }
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/auth/me'),
      api.get('/tutors/profile'),
    ])
      .then(([accountResponse, profileResponse]) => {
        if (!active) return;
        const account = accountResponse.data.user;
        const tutor = profileResponse.data.profile;
        if (tutor) {
          const approved = tutor.applicationStatus === 'APPROVED' &&
            tutor.verificationStatus === 'APPROVED';
          const complete = Boolean(
            tutor.bio?.trim().length >= 30 &&
            account.name?.trim().length >= 2 &&
            /^[6-9]\d{9}$/.test(account.phone || '') &&
            tutor.location?.city?.trim() &&
            tutor.experienceYears >= 0 &&
            tutor.teachingModes?.length
          );
          const locked = [
            'SUBMITTED',
            'INTERVIEW_SCHEDULED',
            'INTERVIEW_COMPLETED',
            'REJECTED',
          ].includes(tutor.applicationStatus || 'DRAFT');
          const nextProfile = {
            ...initialProfile,
            fullName: account.name || '',
            email: account.email || '',
            phone: account.phone || '',
            experience: String(tutor.experienceYears ?? ''),
            teachingMode: (tutor.teachingModes || []).length === 2
              ? 'Both'
              : tutor.teachingModes?.[0] === 'OFFLINE' ? 'Offline' : 'Online',
            location: tutor.location?.city || '',
            locationCoordinates: tutor.location?.coordinates || null,
            bio: tutor.bio || '',
          };
          setProfile(nextProfile);
          setSavedProfile(nextProfile);
          setProfileComplete(complete);
          setProfileLocked(locked);
          setApplicationApproved(approved);
          setVerifiedExpertise(tutor.expertise || []);
          setIsEditing(!locked && !complete);
        } else {
          const nextProfile = {
            ...initialProfile,
            fullName: account.name || '',
            email: account.email || '',
            phone: account.phone || '',
          };
          setProfile(nextProfile);
          setSavedProfile(nextProfile);
          setIsEditing(true);
        }
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load your tutor profile.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const handleChange = (event) => {
    const { name, value } = event.target;

    setProfile((current) => ({
      ...current,
      [name]: value,
      ...(name === 'location' ? { locationCoordinates: null } : {}),
    }));

    setErrors((current) => ({
      ...current,
      [name]: ''
    }));

    setNotice('');
    setError('');
  };

  const validateForm = () => {
    const newErrors = {};

    if (applicationApproved) {
      if (!profile.bio.trim()) {
        newErrors.bio = 'Please add a short professional introduction.';
      } else if (profile.bio.trim().length < 30) {
        newErrors.bio = 'Your introduction should contain at least 30 characters.';
      }
      setErrors(newErrors);
      return Object.keys(newErrors).length === 0;
    }

    if (!profile.fullName.trim()) {
      newErrors.fullName = 'Please enter your full name.';
    }

    if (!profile.email.trim()) {
      newErrors.email = 'Please enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email)) {
      newErrors.email = 'Please enter a valid email address.';
    }

    if (!profile.phone.trim()) {
      newErrors.phone = 'Please enter your phone number.';
    } else if (!/^[6-9]\d{9}$/.test(profile.phone.trim())) {
      newErrors.phone = 'Enter a valid 10-digit Indian mobile number.';
    }

    if (
      profile.experience === '' ||
      Number(profile.experience) < 0
    ) {
      newErrors.experience = 'Please enter valid teaching experience.';
    }

    if (!profile.location.trim()) {
      newErrors.location = 'Enter your city. This is required to apply as a tutor.';
    }

    if (!profile.bio.trim()) {
      newErrors.bio = 'Please add a short professional introduction.';
    } else if (profile.bio.trim().length < 30) {
      newErrors.bio = 'Your introduction should contain at least 30 characters.';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!validateForm()) {
      setNotice('');
      return;
    }

    setSaving(true);
    setError('');
    try {
      if (applicationApproved) {
        await api.put('/tutors/profile', { bio: profile.bio.trim() });
        const saved = { ...profile, bio: profile.bio.trim() };
        setProfile(saved);
        setSavedProfile(saved);
        setIsEditing(false);
        setNotice('Your profile bio has been updated.');
        return;
      }
      const { data: account } = await api.patch('/auth/me', {
        name: profile.fullName.trim(),
        phone: profile.phone.trim(),
      });
      await api.put('/tutors/profile', {
        experienceYears: Number(profile.experience),
        teachingModes: profile.teachingMode === 'Both'
          ? ['ONLINE', 'OFFLINE']
          : [profile.teachingMode.toUpperCase()],
        location: {
          city: profile.location.trim(),
          ...(profile.locationCoordinates
            ? { coordinates: profile.locationCoordinates }
            : {}),
        },
        bio: profile.bio.trim(),
      });
      auth.setUser(account.user);
      const saved = {
        ...profile,
        fullName: account.user.name || '',
        phone: account.user.phone || '',
      };
      setProfile(saved);
      setSavedProfile(saved);
      setProfileComplete(true);
      setIsEditing(false);
      setNotice(applicationMode
        ? 'Your profile details are saved. The subject, qualification, and ID sections below are now available in place.'
        : 'Your tutor profile has been saved.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to save your tutor profile.'));
    } finally {
      setSaving(false);
    }
  };

  const handleCancelEdit = () => {
    setProfile(savedProfile);
    setErrors({});
    setNotice('');
    setError('');
    setIsEditing(false);
  };

  const handleAccountDeleted = () => {
    clearSession();
    auth.setUser(null);
    navigate('/login', { replace: true });
  };

  const completionFields = [
    profile.fullName,
    profile.email,
    profile.phone,
    profile.experience !== '',
    profile.location,
    profile.bio
  ];

  const completedFields = completionFields.filter(
    (field) => field !== '' && field !== false
  ).length;

  const completionPercentage = Math.round(
    (completedFields / completionFields.length) * 100
  );

  return (
    <TutorLayout>
      <div className="tutor-profile-form-page">
        {loading && <div role="status">Loading your profile...</div>}
        <div className="tutor-form-page-heading">
          <div>
            <span className="tutor-form-eyebrow">
              {applicationMode ? 'TUTOR VERIFICATION' : 'YOUR PROFESSIONAL PROFILE'}
            </span>
            <h1>{applicationMode ? 'Tutor application' : 'My Tutor Profile'}</h1>
            <p>
              {applicationMode
                ? 'Complete each section in order. Save your profile details, choose subjects, add a related qualification document, and upload your government ID. Both document types are required before submission.'
                : applicationApproved
                ? 'Your approved teaching details are shown to students. Update your introduction whenever you like.'
                : 'Complete your profile, teaching topics, qualifications, and supporting documents together in this application.'}
            </p>
          </div>

          <div className="tutor-form-completion">
            <span>Profile completion</span>
            <strong>{completionPercentage}%</strong>
            <div className="tutor-form-progress-track">
              <div
                className="tutor-form-progress-fill"
                style={{ width: `${completionPercentage}%` }}
              />
            </div>
          </div>
        </div>

        <section className="tutor-profile-photo-row" aria-label="Optional profile photo">
          <ProfileAvatar user={auth.user} className="tutor-profile-photo" editable />
          <div>
            <strong>Profile photo</strong>
            <p>Optional. Add a clear photo so students can recognize you after your tutor profile is approved.</p>
          </div>
        </section>

        {notice && (
          <div className="tutor-form-notice" role="status">
            <CheckCircle2 size={19} />
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice('')}>
              Dismiss
            </button>
          </div>
        )}
        {error && <div className="tutor-form-notice" role="alert">{error}</div>}

        {applicationApproved && (
          <section className="card tutor-approved-subjects">
            <div className="tutor-form-section-heading">
              <div className="tutor-form-section-icon">
                <GraduationCap size={21} />
              </div>
              <div>
                <h2>Admin-approved teaching subjects</h2>
                <p>These subjects and topics are fixed after verification and are shown to students.</p>
              </div>
            </div>
            {verifiedExpertise.length ? (
              <div className="tutor-approved-subject-list">
                {verifiedExpertise.map((item) => {
                  const subjectId = item.subjectId?._id || item.subjectId;
                  const subjectName = item.subjectId?.name || 'Approved subject';
                  const topics = [
                    ...(item.topicIds || []).map((topic) => topic.name),
                    ...(item.customTopics || []),
                  ];
                  return (
                    <article className="tutor-approved-subject" key={String(subjectId)}>
                      <strong>{subjectName}</strong>
                      <div className="tutor-approved-topic-list">
                        {topics.length ? topics.map((topic) => (
                          <span key={topic}>{topic}</span>
                        )) : <span>Topics not listed</span>}
                      </div>
                    </article>
                  );
                })}
              </div>
            ) : (
              <p className="tutor-approved-empty">No approved teaching subjects are available on this profile.</p>
            )}
          </section>
        )}

        <form className="card tutor-profile-edit-form" onSubmit={handleSubmit}>
          {profileLocked && !applicationApproved && (
            <p className="tutor-profile-locked-message" role="status">
              Your professional profile is locked because your application has been submitted or received a final decision.
            </p>
          )}
          <fieldset className="tutor-profile-edit-fields" disabled={profileLocked || !isEditing || loading || saving}>
          <section className="tutor-form-section">
            <div className="tutor-form-section-heading">
              <div className="tutor-form-section-icon">
                <UserRound size={21} />
              </div>
              <div>
                <h2>Personal information</h2>
                <p>Enter your basic contact details.</p>
              </div>
            </div>

            <div className="tutor-profile-fields-grid">
              <div className="form-group">
                <label htmlFor="tutorFullName">Full name *</label>
                <input
                  id="tutorFullName"
                  name="fullName"
                  value={profile.fullName}
                  onChange={handleChange}
                  disabled={applicationApproved}
                  placeholder="Enter your full name"
                  aria-invalid={Boolean(errors.fullName)}
                />
                {errors.fullName && (
                  <span className="tutor-field-error">{errors.fullName}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="tutorEmail">Email address *</label>
                <input
                  id="tutorEmail"
                  name="email"
                  type="email"
                  value={profile.email}
                  onChange={handleChange}
                  disabled
                  placeholder="you@example.com"
                  aria-invalid={Boolean(errors.email)}
                />
                {errors.email && (
                  <span className="tutor-field-error">{errors.email}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="tutorPhone">Mobile number *</label>
                <input
                  id="tutorPhone"
                  name="phone"
                  type="tel"
                  value={profile.phone}
                  onChange={handleChange}
                  disabled={applicationApproved}
                  placeholder="10-digit mobile number"
                  maxLength={10}
                  aria-invalid={Boolean(errors.phone)}
                />
                {errors.phone && (
                  <span className="tutor-field-error">{errors.phone}</span>
                )}
              </div>

              <div className="form-group">
                <label htmlFor="tutorLocation">Teaching city or service area *</label>
                <input
                  id="tutorLocation"
                  name="location"
                  value={profile.location}
                  onChange={handleChange}
                  disabled={applicationApproved}
                  placeholder="e.g. Lucknow, Uttar Pradesh"
                  required
                />
                <span className="tutor-field-help">
                  This is your public teaching area. Your private current-location pin is managed in the top bar and is not shown on your profile.
                </span>
                {errors.location && <span className="tutor-field-error">{errors.location}</span>}
              </div>
            </div>
          </section>

          </fieldset>
          <fieldset className="tutor-profile-edit-fields" disabled={profileLocked || !isEditing || loading || saving}>
          <section className="tutor-form-section">
            <div className="tutor-form-section-heading">
              <div className="tutor-form-section-icon">
                <GraduationCap size={21} />
              </div>
              <div>
                <h2>Professional profile</h2>
                <p>Describe your experience and preferred teaching setup.</p>
              </div>
            </div>

            <div className="tutor-profile-fields-grid">
              <div className="form-group">
                <label htmlFor="tutorExperience">
                  Teaching experience (years) *
                </label>
                <input
                  id="tutorExperience"
                  name="experience"
                  type="number"
                  min="0"
                  max="60"
                  step="0.5"
                  value={profile.experience}
                  onChange={handleChange}
                  disabled={applicationApproved}
                  placeholder="e.g. 2"
                  aria-invalid={Boolean(errors.experience)}
                />
                {errors.experience && (
                  <span className="tutor-field-error">
                    {errors.experience}
                  </span>
                )}
              </div>
            </div>
          </section>

          <section className="tutor-form-section">
            <div className="tutor-form-section-heading">
              <div className="tutor-form-section-icon">
                <GraduationCap size={21} />
              </div>
              <div>
                <h2>Teaching preferences</h2>
                <p>Set your teaching mode and introduction. Subjects are part of the tutor application.</p>
              </div>
            </div>

            <div className="tutor-profile-fields-grid">
              <div className="form-group tutor-mode-field">
                <label htmlFor="tutorTeachingMode">Teaching mode *</label>
                <select
                  id="tutorTeachingMode"
                  name="teachingMode"
                  value={profile.teachingMode}
                  onChange={handleChange}
                  disabled={applicationApproved}
                >
                  <option value="Online">Online only</option>
                  <option value="Offline">Offline only</option>
                  <option value="Both">Online and offline</option>
                </select>
              </div>

              <div className="form-group tutor-bio-field">
                <label htmlFor="tutorBio">Professional introduction *</label>
                <textarea
                  id="tutorBio"
                  name="bio"
                  value={profile.bio}
                  onChange={handleChange}
                  disabled={applicationApproved && !isEditing}
                  placeholder="Describe your teaching style, strengths, and how you help students..."
                  rows={5}
                  maxLength={600}
                  aria-invalid={Boolean(errors.bio)}
                />
                <span className="tutor-field-help">
                  {profile.bio.length}/600 characters
                </span>
                {errors.bio && (
                  <span className="tutor-field-error">{errors.bio}</span>
                )}
              </div>
            </div>
          </section>

          </fieldset>
          <div className="tutor-profile-form-footer">
            <p>
              <MapPin size={16} />
              Your information helps students discover suitable tutors.
            </p>
            {isEditing ? (
              <>
                <button
                  type="button"
                  className="student-profile-reset-button"
                  onClick={handleCancelEdit}
                  disabled={saving || loading}
                >
                  <RotateCcw size={17} />
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={saving || loading}>
                  <Save size={18} />
                  {saving ? 'Saving...' : applicationMode ? 'Save profile details' : 'Save profile'}
                </button>
              </>
            ) : !profileLocked || applicationApproved ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setIsEditing(true)}
                disabled={loading}
              >
                <Pencil size={17} />
                {applicationApproved ? 'Edit bio' : 'Edit profile'}
              </button>
            ) : null}
          </div>
          {applicationMode && (
            <Qualifications embedded profileReady={profileComplete || profileLocked} registerApplicationSubmit={registerApplicationSubmit} />
          )}
          {applicationMode && !profileLocked && !applicationApproved && (
            <section className="qualification-submit-panel" aria-label="Submit tutor application">
              <div>
                <h2>Submit your tutor application</h2>
                <p>{profileComplete ? 'Review your selected subjects, subject-related qualification documents, and government ID. The application will be sent to the TutorRush team for verification.' : 'Save your personal and professional details above, then complete the subject and document sections. You can submit only after all required details and both document types are complete.'}</p>
              </div>
              <button
                type="button"
                className="btn btn-primary qualification-submit"
                onClick={handleFinalApplicationSubmit}
                disabled={!profileComplete || !applicationSubmitHandler || applicationSubmitting || saving || loading}
              >
                {applicationSubmitting ? 'Submitting...' : 'Submit tutor application'}
              </button>
            </section>
          )}
        </form>
        <div className="profile-danger-zone">
          <div>
            <h3>Delete account</h3>
            <p>Changed your mind? You can permanently delete your account without completing or submitting this application.</p>
          </div>
          <DeleteAccountButton onDeleted={handleAccountDeleted} />
        </div>
        {!applicationMode && <ChangePasswordForm />}
      </div>
    </TutorLayout>
  );
}

export default TutorProfileForm;
