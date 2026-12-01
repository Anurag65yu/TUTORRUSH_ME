import { Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { useContext, useEffect, useState } from 'react';

import AuthContext from './context/AuthContext.jsx';
import Home from './pages/Home.jsx';
import About from './pages/About.jsx';
import Contact from './pages/Contact.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import ForgotPassword from './pages/ForgotPassword.jsx';
import ResetPassword from './pages/ResetPassword.jsx';
import VerifyEmail from './pages/VerifyEmail.jsx';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import { api, errorMessage } from './services/api.js';
import NotFound from './pages/NotFound.jsx';

import StudentDashboard from './pages/student/StudentDashboard.jsx';
import StudentProfile from './pages/student/StudentProfile.jsx';
import TutorSearch from './pages/student/TutorSearch.jsx';
import StudentTutorProfile from './pages/student/TutorProfile.jsx';
import CreateRequirement from './pages/student/CreateRequirement.jsx';
import AppointmentHistory from './pages/student/AppointmentHistory.jsx';

import TutorDashboard from './pages/tutor/TutorDashboard.jsx';
import TutorProfileForm from './pages/tutor/TutorProfileForm.jsx';
import Availability from './pages/tutor/Availability.jsx';
import Pricing from './pages/tutor/Pricing.jsx';
import AppointmentRequests from './pages/tutor/AppointmentRequests.jsx';

import AdminDashboard from './pages/admin/AdminDashboard.jsx';
import TutorVerification from './pages/admin/TutorVerification.jsx';
import PayoutRequests from './pages/admin/PayoutRequests.jsx';
import SessionMonitoring from './pages/admin/SessionMonitoring.jsx';

function RoleAwareHome() {
  const auth = useContext(AuthContext);
  const roles = auth?.user?.roles?.length ? auth.user.roles : [auth?.user?.role];

  if (auth?.loading) {
    return <div className="protected-route-loading"><p>Checking your login status...</p></div>;
  }
  if (roles.includes('ADMIN')) return <Navigate to="/admin/dashboard" replace />;
  if (
    auth?.user?.role === 'TUTOR' ||
    (roles.includes('TUTOR') && !roles.includes('STUDENT'))
  ) {
    return <Navigate to="/tutor/dashboard" replace />;
  }
  if (roles.includes('STUDENT')) return <Navigate to="/student/dashboard" replace />;
  return <Home />;
}

function ApprovedTutorRoute() {
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/tutors/profile')
      .then(({ data }) => {
        if (!active) return;
        const profile = data.profile;
        setStatus(profile?.applicationStatus === 'APPROVED' && profile?.profileStatus === 'ACTIVE'
          ? 'approved'
          : 'unapproved');
      })
      .catch((requestError) => {
        if (active) {
          setError(errorMessage(requestError, 'Unable to verify your tutor approval.'));
          setStatus('error');
        }
      });
    return () => { active = false; };
  }, []);

  if (status === 'loading') {
    return <div className="protected-route-loading"><p>Checking tutor approval...</p></div>;
  }
  if (status === 'unapproved') return <Navigate to="/tutor/dashboard" replace />;
  if (status === 'error') {
    return <div role="alert">{error}</div>;
  }
  return <Outlet />;
}

function DraftTutorRoute() {
  const [status, setStatus] = useState('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/tutors/profile')
      .then(({ data }) => {
        if (!active) return;
        const applicationStatus = data.profile?.applicationStatus || 'DRAFT';
        setStatus(applicationStatus === 'DRAFT' ? 'draft' : 'not-draft');
      })
      .catch((requestError) => {
        if (active) {
          setError(errorMessage(requestError, 'Unable to load your tutor application.'));
          setStatus('error');
        }
      });
    return () => { active = false; };
  }, []);

  if (status === 'loading') {
    return <div className="protected-route-loading"><p>Loading your tutor application...</p></div>;
  }
  if (status === 'not-draft') return <Navigate to="/tutor/dashboard" replace />;
  if (status === 'error') {
    return <div role="alert">{error}</div>;
  }
  return <TutorProfileForm applicationMode />;
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<RoleAwareHome />} />
      <Route path="/about" element={<About />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />

      <Route element={<ProtectedRoute allowedRoles={['STUDENT']} />}>
        <Route path="/student" element={<Navigate to="/student/dashboard" replace />} />
        <Route path="/student/dashboard" element={<StudentDashboard />} />
        <Route path="/student/profile" element={<StudentProfile />} />
        <Route path="/student/tutors" element={<TutorSearch />} />
        <Route path="/student/tutors/:id" element={<StudentTutorProfile />} />
        <Route path="/student/requirements/new" element={<CreateRequirement />} />
        <Route path="/student/appointments" element={<AppointmentHistory />} />
        <Route path="/student/reviews" element={<Navigate to="/student/appointments" replace />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['TUTOR']} />}>
        <Route path="/tutor" element={<Navigate to="/tutor/dashboard" replace />} />
        <Route path="/tutor/application" element={<DraftTutorRoute />} />
        <Route path="/tutor/dashboard" element={<TutorDashboard />} />
        <Route element={<ApprovedTutorRoute />}>
          <Route path="/tutor/profile" element={<TutorProfileForm />} />
          <Route path="/tutor/qualifications" element={<Navigate to="/tutor/profile" replace />} />
          <Route path="/tutor/availability" element={<Availability />} />
          <Route path="/tutor/pricing" element={<Pricing />} />
          <Route path="/tutor/appointments" element={<AppointmentRequests />} />
        </Route>
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['ADMIN']} />}>
        <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
        <Route path="/admin/dashboard" element={<AdminDashboard />} />
        <Route path="/admin/verification" element={<TutorVerification />} />
        <Route path="/admin/sessions" element={<SessionMonitoring />} />
        <Route path="/admin/withdrawals" element={<PayoutRequests />} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

export default App;
