import { useContext, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link } from 'react-router-dom';
import {
  GraduationCap,
  User,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ArrowRight,
  BookOpen
} from 'lucide-react';
import MainLayout from '../layouts/MainLayout.jsx';
import { api, errorMessage } from '../services/api.js';
import AuthContext from '../context/AuthContext.jsx';
import GoogleAuthButton from '../components/GoogleAuthButton.jsx';

const MIN_PASSWORD_LENGTH = 12;

function Register() {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    role: 'student',
    password: '',
    confirmPassword: ''
  });

  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState('');
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState('');

  const handleChange = (event) => {
    const { name, value } = event.target;

    setFormData((previous) => ({
      ...previous,
      [name]: value
    }));

    setError('');
    setNotice('');
  };

  const handleGoogleCredential = async (credential) => {
    setGoogleLoading(true);
    setError('');
    try {
      const user = await auth.loginWithGoogle({
        credential,
        mode: 'register',
        role: formData.role.toUpperCase(),
      });
      const roles = user.roles?.length ? user.roles : [user.role];
      const defaultPath = roles.includes('ADMIN')
        ? '/admin/dashboard'
        : (user.role === 'TUTOR' ||
          (roles.includes('TUTOR') && !roles.includes('STUDENT')))
          ? '/tutor/dashboard'
          : '/student/dashboard';
      navigate(defaultPath, { replace: true });
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to create your account with Google.'));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!formData.name.trim() || !formData.email.trim()) {
      setError('Please enter your name and email address.');
      return;
    }

    if (formData.password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const { data } = await api.post('/auth/register', {
        name: formData.name.trim(),
        email: formData.email.trim(),
        password: formData.password,
        role: formData.role.toUpperCase(),
      });
      setNotice(data.message);
      setRegisteredEmail(formData.email.trim());
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to create your account.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setResending(true);
    setError('');
    setResendNotice('');
    try {
      const { data } = await api.post('/auth/resend-verification', {
        email: registeredEmail,
      });
      setResendNotice(data.message);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to resend the verification email.'));
    } finally {
      setResending(false);
    }
  };

  return (
    <MainLayout>
      <section className="auth-section">
        <div className="container auth-container">
          <div className="auth-illustration">
            <div className="auth-illustration-content">
              <div className="auth-icon-large">
                <GraduationCap size={48} />
              </div>

              <h1>Join TutorRush today!</h1>

              <p>
                Create an account to find tutors for the exact topic you
                need, or share your knowledge as a tutor.
              </p>

              <div className="auth-benefit">
                <span><BookOpen size={20} /></span>
                <div>
                  <h3>Learn your way</h3>
                  <p>Find help for the exact topic you need.</p>
                </div>
              </div>

              <div className="auth-benefit">
                <span><GraduationCap size={20} /></span>
                <div>
                  <h3>Teach what you know</h3>
                  <p>Help students understand difficult topics.</p>
                </div>
              </div>
            </div>

            <div className="auth-decoration auth-decoration-one"></div>
            <div className="auth-decoration auth-decoration-two"></div>
          </div>

          <div className="auth-form-wrapper">
            <div className="auth-form-card">
              <div className="auth-mobile-logo">
                <GraduationCap size={30} />
                <span>Tutor<span className="logo-highlight">Rush</span></span>
              </div>

              <div className="auth-heading">
                <span className="section-label">GET STARTED</span>
                <h2>Create your account</h2>
                <p>Fill in your details to join TutorRush.</p>
              </div>

              {error && (
                <div className="auth-error" role="alert">
                  {error}
                </div>
              )}

              {notice && (
                <div className="auth-success" role="status">
                  {notice}
                  <p>You can sign in after verifying your email.</p>
                  <button
                    className="auth-small-link auth-resend-link"
                    type="button"
                    onClick={handleResendVerification}
                    disabled={resending}
                  >
                    {resending ? 'Sending…' : 'Resend verification email'}
                  </button>
                  {resendNotice && <p>{resendNotice}</p>}
                </div>
              )}

              <form onSubmit={handleSubmit} hidden={Boolean(notice)}>
                <div className="form-group">
                  <label htmlFor="register-role">I want to join as</label>
                  <select
                    id="register-role"
                    name="role"
                    value={formData.role}
                    onChange={handleChange}
                    required
                  >
                    <option value="student">Student</option>
                    <option value="tutor">Tutor</option>
                  </select>
                </div>

                {!notice && import.meta.env.VITE_GOOGLE_CLIENT_ID && (
                  <>
                    <GoogleAuthButton
                      text="signup_with"
                      onCredential={handleGoogleCredential}
                      onError={setError}
                    />
                    {googleLoading && <p className="auth-helper-note">Creating your account with Google…</p>}
                    <div className="auth-divider auth-google-divider">
                      <span>OR SIGN UP WITH EMAIL</span>
                    </div>
                  </>
                )}

                <div className="form-group">
                  <label htmlFor="register-name">Full Name</label>

                  <div className="auth-input-wrapper">
                    <User size={19} className="auth-input-icon" />
                    <input
                      id="register-name"
                      type="text"
                      name="name"
                      placeholder="Enter your full name"
                      value={formData.name}
                      onChange={handleChange}
                      autoComplete="name"
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="register-email">Email Address</label>

                  <div className="auth-input-wrapper">
                    <Mail size={19} className="auth-input-icon" />
                    <input
                      id="register-email"
                      type="email"
                      name="email"
                      placeholder="you@example.com"
                      value={formData.email}
                      onChange={handleChange}
                      autoComplete="email"
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="register-password">Password</label>

                  <div className="auth-input-wrapper">
                    <Lock size={19} className="auth-input-icon" />

                    <input
                      id="register-password"
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`}
                      value={formData.password}
                      onChange={handleChange}
                      autoComplete="new-password"
                      minLength={MIN_PASSWORD_LENGTH}
                      required
                    />

                    <button
                      type="button"
                      className="password-toggle"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff size={19} /> : <Eye size={19} />}
                    </button>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="register-confirm">Confirm Password</label>

                  <div className="auth-input-wrapper">
                    <Lock size={19} className="auth-input-icon" />
                    <input
                      id="register-confirm"
                      type={showPassword ? 'text' : 'password'}
                      name="confirmPassword"
                      placeholder="Re-enter your password"
                      value={formData.confirmPassword}
                      onChange={handleChange}
                      autoComplete="new-password"
                      required
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary auth-submit"
                  disabled={loading}
                >
                  {loading ? 'Please wait...' : 'Create Account'}
                  {!loading && <ArrowRight size={19} />}
                </button>
              </form>

              <div className="auth-divider">
                <span>ALREADY A MEMBER?</span>
              </div>

              <p className="auth-switch">
                Already have an account?{' '}
                <Link to="/login">Login</Link>
              </p>

              <p className="auth-helper-note">
                We will send a verification link to secure your new account.
              </p>
            </div>
          </div>
        </div>
      </section>
    </MainLayout>
  );
}

export default Register;
