import { useContext, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  UserRound,
  Mail,
  Phone,
  GraduationCap,
  MapPin,
  BookOpen,
  Save,
  RotateCcw,
  CheckCircle,
  Pencil,
} from 'lucide-react';

import StudentLayout from '../../layouts/StudentLayout.jsx';
import DeleteAccountButton from '../../components/DeleteAccountButton.jsx';
import ChangePasswordForm from '../../components/ChangePasswordForm.jsx';
import AuthContext from '../../context/AuthContext.jsx';
import { api, clearSession, errorMessage } from '../../services/api.js';
import ProfileAvatar from '../../components/ProfileAvatar.jsx';

const initialProfile = {
  fullName: '',
  email: '',
  phone: '',
  education: '',
  institution: '',
  city: '',
  subjects: '',
  bio: '',
};

function StudentProfile() {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();
  const [profile, setProfile] = useState(initialProfile);
  const [savedProfile, setSavedProfile] = useState(initialProfile);
  const [saved, setSaved] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    async function loadProfile() {
      try {
        const { data } = await api.get('/students/profile');
        const nextProfile = {
          fullName: data.user?.name || '',
          email: data.user?.email || '',
          phone: data.user?.phone || '',
          education: data.profile?.educationLevel || '',
          institution: data.profile?.institution || '',
          city: data.profile?.location?.city || '',
          subjects: (data.profile?.subjects || []).join(', '),
          bio: data.profile?.learningPreferences || '',
        };
        if (active) {
          setProfile(nextProfile);
          setSavedProfile(nextProfile);
          setIsEditing(!data.profile);
        }
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Unable to load your profile.'));
      } finally {
        if (active) setLoading(false);
      }
    }

    loadProfile();
    return () => { active = false; };
  }, []);

  const handleChange = (event) => {
    const { name, value } = event.target;

    setProfile((previous) => ({
      ...previous,
      [name]: value,
    }));

    setSaved(false);
    setError('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const [{ data: account }, { data: student }] = await Promise.all([
        api.patch('/auth/me', { name: profile.fullName.trim(), phone: profile.phone.trim() }),
        api.put('/students/profile', {
          educationLevel: profile.education,
          institution: profile.institution.trim(),
          location: { city: profile.city.trim() },
          subjects: profile.subjects.split(',').map(subject => subject.trim()).filter(Boolean),
          learningPreferences: profile.bio.trim(),
        }),
      ]);
      const nextProfile = {
        ...profile,
        fullName: account.user.name,
        email: account.user.email,
        phone: account.user.phone || '',
        subjects: (student.profile.subjects || []).join(', '),
        bio: student.profile.learningPreferences || '',
      };
      setProfile(nextProfile);
      setSavedProfile(nextProfile);
      auth.setUser(account.user);
      setSaved(true);
      setIsEditing(false);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to save your profile.'));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setProfile(savedProfile);
    setSaved(false);
    setError('');
    setIsEditing(false);
  };

  const handleAccountDeleted = () => {
    clearSession();
    auth.setUser(null);
    navigate('/login', { replace: true });
  };

  const initials = profile.fullName.trim()
    ? profile.fullName
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0].toUpperCase())
        .join('')
    : 'ST';

  return (
    <StudentLayout>
      <div className="student-profile-page">
        <div className="student-profile-header">
          <div>
            <span className="student-profile-eyebrow">
              ACCOUNT SETTINGS
            </span>
            <h1>My Profile</h1>
            <p>
              Manage your personal information and learning preferences.
            </p>
          </div>
        </div>

        <div className="student-profile-content">
          <aside className="student-profile-sidebar-card">
            <ProfileAvatar
              user={auth.user}
              className="student-profile-avatar"
              editable
              initials={initials}
            />
            <p className="profile-photo-optional-note">Profile photo · optional</p>

            <h2>{profile.fullName || 'Your Name'}</h2>

            <p className="student-profile-role">
              <GraduationCap size={16} />
              Student Account
            </p>

            <div className="student-profile-divider" />

            <div className="student-profile-sidebar-info">
              <div>
                <Mail size={17} />
                <span>{profile.email || 'Add your email'}</span>
              </div>

              <div>
                <Phone size={17} />
                <span>{profile.phone || 'Add your phone number'}</span>
              </div>

              <div>
                <MapPin size={17} />
                <span>{profile.city || 'Add your city'}</span>
              </div>
            </div>

            <div className="student-profile-tip">
              <BookOpen size={20} />
              <div>
                <strong>Personalize your learning</strong>
                <p>
                  Add your subjects and education details to make your
                  learning profile more useful.
                </p>
              </div>
            </div>
          </aside>

          <section className="student-profile-form-card">
            <div className="student-profile-form-heading">
              <div>
                <h2>Personal Information</h2>
                <p>Update the details associated with your account.</p>
              </div>

              <div className="student-profile-form-icon">
                <UserRound size={22} />
              </div>
            </div>

            {saved && (
              <div className="student-profile-success">
                <CheckCircle size={19} />
                <span>
                  Profile details saved to your account.
                </span>
              </div>
            )}

            {error && <div className="auth-error" role="alert">{error}</div>}

            <form onSubmit={handleSubmit} aria-busy={loading}>
              <fieldset className="profile-fields" disabled={!isEditing || loading || saving}>
              <div className="student-profile-form-grid">
                <div className="form-group">
                  <label htmlFor="fullName">Full Name</label>
                  <input
                    id="fullName"
                    name="fullName"
                    type="text"
                    placeholder="Enter your full name"
                    value={profile.fullName}
                    onChange={handleChange}
                    autoComplete="name"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="email">Email Address</label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    placeholder="Enter your email address"
                    value={profile.email}
                    autoComplete="email"
                    readOnly
                    aria-readonly="true"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="phone">Phone Number</label>
                  <input
                    id="phone"
                    name="phone"
                    type="tel"
                    inputMode="numeric"
                    placeholder="Enter your 10-digit number"
                    value={profile.phone}
                    onChange={handleChange}
                    autoComplete="tel"
                    pattern="[0-9]{10}"
                    title="Enter a 10-digit phone number."
                    maxLength={10}
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="education">Current Education</label>
                  <select
                    id="education"
                    name="education"
                    value={profile.education}
                    onChange={handleChange}
                    required
                  >
                    <option value="">Select your education</option>
                    <option value="SCHOOL">School</option>
                    <option value="UNDERGRADUATE">Undergraduate</option>
                    <option value="POSTGRADUATE">Postgraduate</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="institution">School / College</label>
                  <input
                    id="institution"
                    name="institution"
                    type="text"
                    placeholder="Enter school or college name"
                    value={profile.institution}
                    onChange={handleChange}
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="city">City</label>
                  <input
                    id="city"
                    name="city"
                    type="text"
                    placeholder="Enter your city"
                    value={profile.city}
                    onChange={handleChange}
                    autoComplete="address-level2"
                  />
                </div>

                <div className="form-group student-profile-full-width">
                  <label htmlFor="subjects">Subjects You Need Help With</label>
                  <input
                    id="subjects"
                    name="subjects"
                    type="text"
                    placeholder="e.g. Mathematics, Physics, Java"
                    value={profile.subjects}
                    onChange={handleChange}
                  />
                  <small>
                    Separate multiple subjects with commas.
                  </small>
                </div>

                <div className="form-group student-profile-full-width">
                  <label htmlFor="bio">About Me</label>
                  <textarea
                    id="bio"
                    name="bio"
                    rows={4}
                    placeholder="Tell tutors about your learning goals..."
                    value={profile.bio}
                    onChange={handleChange}
                    maxLength={500}
                  />
                  <small>{profile.bio.length}/500 characters</small>
                </div>
              </div>
              </fieldset>

              <div className="student-profile-form-actions">
                {isEditing ? (
                  <>
                    <button
                      type="button"
                      className="student-profile-reset-button"
                      onClick={handleReset}
                      disabled={loading || saving}
                    >
                      <RotateCcw size={17} />
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="student-profile-save-button"
                      disabled={loading || saving}
                    >
                      <Save size={17} />
                      {saving ? 'Saving…' : 'Save Changes'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="student-profile-save-button"
                    onClick={() => setIsEditing(true)}
                    disabled={loading}
                  >
                    <Pencil size={17} />
                    Edit Profile
                  </button>
                )}
              </div>
            </form>
            <div className="profile-danger-zone">
              <div>
                <h3>Delete account</h3>
                <p>Profile and login details will be removed after password confirmation.</p>
              </div>
              <DeleteAccountButton onDeleted={handleAccountDeleted} />
            </div>
            <ChangePasswordForm />
          </section>
        </div>

        <p className="student-profile-note">
          Your account details and learning preferences are saved securely to TutorRush.
        </p>
      </div>
    </StudentLayout>
  );
}

export default StudentProfile;
