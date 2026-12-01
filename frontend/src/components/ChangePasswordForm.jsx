import { useContext, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import AuthContext from '../context/AuthContext.jsx';
import { api, clearSession, errorMessage } from '../services/api.js';

const MIN_PASSWORD_LENGTH = 12;

function ChangePasswordForm() {
  const auth = useContext(AuthContext);
  const navigate = useNavigate();
  const [form, setForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const handleChange = (event) => {
    setForm((previous) => ({ ...previous, [event.target.name]: event.target.value }));
    setError('');
    setNotice('');
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (form.newPassword.length < MIN_PASSWORD_LENGTH) {
      setError(`New password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    if (form.newPassword !== form.confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const { data } = await api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      });
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setNotice(
        data.securityNoticeSent === false
          ? 'Password changed, but we could not send the security email.'
          : 'Password changed. A security confirmation was emailed to you.',
      );
      clearSession();
      auth.setUser(null);
      window.setTimeout(() => navigate('/login', { replace: true }), 1400);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to change your password.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="account-security-card" aria-labelledby="change-password-heading">
      <div className="account-security-heading">
        <span className="account-security-icon"><KeyRound size={20} /></span>
        <div>
          <h3 id="change-password-heading">Change password</h3>
          <p>
            Update your password. You will need to sign in again afterward.{' '}
            <Link to="/forgot-password" className="auth-small-link">Forgot your current password?</Link>
          </p>
        </div>
      </div>
      {error && <div className="auth-error" role="alert">{error}</div>}
      {notice && <div className="auth-success" role="status">{notice} Redirecting to sign in…</div>}
      <form className="account-security-form" onSubmit={handleSubmit}>
        <div className="form-group">
          <label htmlFor="current-password">Current password</label>
          <input
            id="current-password"
            name="currentPassword"
            type="password"
            autoComplete="current-password"
            value={form.currentPassword}
            onChange={handleChange}
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="new-password">New password</label>
          <input
            id="new-password"
            name="newPassword"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={form.newPassword}
            onChange={handleChange}
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="confirm-new-password">Confirm new password</label>
          <input
            id="confirm-new-password"
            name="confirmPassword"
            type="password"
            autoComplete="new-password"
            minLength={MIN_PASSWORD_LENGTH}
            value={form.confirmPassword}
            onChange={handleChange}
            required
          />
        </div>
        <button className="btn btn-primary" type="submit" disabled={saving || Boolean(notice)}>
          {saving ? 'Updating…' : 'Update password'}
        </button>
      </form>
    </section>
  );
}

export default ChangePasswordForm;
