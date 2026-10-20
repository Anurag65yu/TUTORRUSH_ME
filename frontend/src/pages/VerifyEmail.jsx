import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, GraduationCap } from 'lucide-react';
import MainLayout from '../layouts/MainLayout.jsx';
import { api, errorMessage } from '../services/api.js';

function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const [state, setState] = useState({ loading: true, error: '', message: '' });

  useEffect(() => {
    async function verify() {
      const token = searchParams.get('token');
      if (!token) {
        setState({ loading: false, error: 'The verification link is missing its token.', message: '' });
        return;
      }

      try {
        const { data } = await api.post('/auth/verify-email', { token });
        setState({ loading: false, error: '', message: data.message });
      } catch (requestError) {
        setState({ loading: false, error: errorMessage(requestError, 'Unable to verify this email.'), message: '' });
      }
    }

    verify();
  }, [searchParams]);

  return (
    <MainLayout>
      <section className="auth-section">
        <div className="container auth-container">
          <div className="auth-form-wrapper">
            <div className="auth-form-card">
              <div className="auth-mobile-logo"><GraduationCap size={30} /><span>Tutor<span className="logo-highlight">Rush</span></span></div>
              <div className="auth-heading"><span className="section-label">EMAIL VERIFICATION</span><h1>Confirming your email</h1></div>
              {state.loading && <p>Verifying your email address…</p>}
              {state.error && <div className="auth-error" role="alert">{state.error}</div>}
              {state.message && <div className="auth-success" role="status"><CheckCircle2 size={18} /> {state.message}</div>}
              {!state.loading && <p className="auth-switch"><Link to="/login">Continue to login</Link></p>}
            </div>
          </div>
        </div>
      </section>
    </MainLayout>
  );
}

export default VerifyEmail;
