import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, GraduationCap, Lock } from 'lucide-react';
import MainLayout from '../layouts/MainLayout.jsx';
import { api, errorMessage } from '../services/api.js';

function ResetPassword() {
  const [searchParams] = useSearchParams();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const token = searchParams.get('token');
    if (!token) return setError('The reset link is missing its token.');
    if (password.length < 12) return setError('Password must be at least 12 characters long.');
    if (password !== confirmPassword) return setError('Passwords do not match.');

    setLoading(true);
    setError('');
    try {
      const { data } = await api.post('/auth/reset-password', { token, password });
      setNotice(
        data.securityNoticeSent === false
          ? `${data.message} We could not send the security confirmation email.`
          : data.message,
      );
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to reset your password.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <MainLayout>
      <section className="auth-section">
        <div className="container auth-container">
          <div className="auth-form-wrapper"><div className="auth-form-card">
            <div className="auth-mobile-logo"><GraduationCap size={30} /><span>Tutor<span className="logo-highlight">Rush</span></span></div>
            <div className="auth-heading"><span className="section-label">RESET PASSWORD</span><h1>Create a new password</h1><p>Use at least 12 characters to protect your account.</p></div>
            {error && <div className="auth-error" role="alert">{error}</div>}
            {notice ? <div className="auth-success" role="status">{notice} <Link to="/login">Sign in</Link></div> : <form onSubmit={handleSubmit}>
              <div className="form-group"><label htmlFor="new-password">New password</label><div className="auth-input-wrapper"><Lock size={19} className="auth-input-icon" /><input id="new-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" minLength="12" required /></div></div>
              <div className="form-group"><label htmlFor="confirm-password">Confirm new password</label><div className="auth-input-wrapper"><Lock size={19} className="auth-input-icon" /><input id="confirm-password" type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} autoComplete="new-password" minLength="12" required /></div></div>
              <button type="submit" className="btn btn-primary auth-submit" disabled={loading}>{loading ? 'Resetting…' : 'Reset password'} {!loading && <ArrowRight size={19} />}</button>
            </form>}
          </div></div>
        </div>
      </section>
    </MainLayout>
  );
}

export default ResetPassword;
