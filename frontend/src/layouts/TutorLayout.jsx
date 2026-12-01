import { useContext, useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import {
  GraduationCap,
  LayoutDashboard,
  UserRound,
  CalendarClock,
  IndianRupee,
  ClipboardList,
  Menu,
  X,
  LogOut,
  Home
} from 'lucide-react';
import AuthContext from '../context/AuthContext.jsx';
import { api, errorMessage } from '../services/api.js';
import CurrentLocationIndicator from '../components/CurrentLocationIndicator.jsx';
import ProfileAvatar from '../components/ProfileAvatar.jsx';

function TutorLayout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();
  const auth = useContext(AuthContext);
  const [applicationStatus, setApplicationStatus] = useState('LOADING');
  const [profileError, setProfileError] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/tutors/profile')
      .then(({ data }) => {
        if (active) {
          setApplicationStatus(data.profile?.applicationStatus || 'DRAFT');
        }
      })
      .catch((requestError) => {
        if (active) {
          setProfileError(errorMessage(requestError, 'Unable to load tutor access.'));
          setApplicationStatus('ERROR');
        }
      });
    return () => { active = false; };
  }, []);

  const activeTutorItems = [
    {
      label: 'Dashboard',
      path: '/tutor/dashboard',
      icon: LayoutDashboard
    },
    {
      label: 'My Profile',
      path: '/tutor/profile',
      icon: UserRound
    },
    {
      label: 'Accepting Requests',
      path: '/tutor/availability',
      icon: CalendarClock
    },
    {
      label: 'My Pricing',
      path: '/tutor/pricing',
      icon: IndianRupee
    },
    {
      label: 'Appointment Requests',
      path: '/tutor/appointments',
      icon: ClipboardList
    }
  ];
  const navItems = applicationStatus === 'APPROVED'
    ? activeTutorItems
    : applicationStatus === 'DRAFT'
      ? [{ label: 'Complete application', path: '/tutor/application', icon: UserRound }]
      : ['SUBMITTED', 'INTERVIEW_SCHEDULED', 'INTERVIEW_COMPLETED', 'REMOVED'].includes(applicationStatus)
        ? [{ label: 'Application status', path: '/tutor/dashboard', icon: LayoutDashboard }]
        : [];

  const closeSidebar = () => setSidebarOpen(false);

  const handleLogout = async () => {
    await auth.logout();
    navigate('/login');
  };

  return (
    <div className="tutor-layout">
      {sidebarOpen && (
        <div
          className="tutor-sidebar-overlay"
          onClick={closeSidebar}
        />
      )}

      <aside
        className={`tutor-sidebar ${
          sidebarOpen ? 'tutor-sidebar-open' : ''
        }`}
      >
        <Link to="/" className="tutor-brand" onClick={closeSidebar}>
          <span className="tutor-brand-icon">
            <GraduationCap size={27} />
          </span>
          <span>
            Tutor<span>Rush</span>
          </span>
        </Link>

        <div className="tutor-sidebar-label">TUTOR MENU</div>
        {profileError && <div className="tutor-sidebar-label" role="alert">{profileError}</div>}

        <nav className="tutor-nav">
          {navItems.map((item) => {
            const Icon = item.icon;

            return (
              <NavLink
                key={item.path}
                to={item.path}
                className={({ isActive }) =>
                  `tutor-nav-link ${isActive ? 'active' : ''}`
                }
                onClick={closeSidebar}
              >
                <Icon size={20} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="tutor-sidebar-bottom">
          <Link
            to="/"
            className="tutor-nav-link"
            onClick={closeSidebar}
          >
            <Home size={20} />
            <span>Visit Website</span>
          </Link>

          <button
            type="button"
            className="tutor-nav-link tutor-logout"
            onClick={handleLogout}
          >
            <LogOut size={20} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      <div className="tutor-main">
        <header className="tutor-topbar">
          <button
            type="button"
            className="tutor-menu-toggle"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
            aria-expanded={sidebarOpen}
          >
            {sidebarOpen ? <X size={23} /> : <Menu size={23} />}
          </button>

          <div className="tutor-topbar-title">
            <span>
              {applicationStatus === 'APPROVED'
                ? 'Tutor Portal'
                : applicationStatus === 'REMOVED' ? 'Tutor Access' : 'Tutor Application'}
            </span>
            <p>
              {applicationStatus === 'APPROVED'
                ? 'Manage your teaching activities'
                : applicationStatus === 'REMOVED'
                  ? 'Review your tutor access status'
                  : 'Complete your verification to join TutorRush'}
            </p>
          </div>

          <div className="tutor-topbar-actions">
            <CurrentLocationIndicator audience="tutor" />
            <Link
              to={applicationStatus === "APPROVED" ? "/tutor/profile" : applicationStatus === "DRAFT" ? "/tutor/application" : "/tutor/dashboard"}
              className="tutor-topbar-avatar-link"
              aria-label="Open your tutor profile"
              title="My Tutor Profile"
            >
              <ProfileAvatar user={auth.user} className="tutor-topbar-avatar" />
            </Link>
          </div>
        </header>

        <main className="tutor-page-content">
          {children}
        </main>

        <footer className="tutor-dashboard-footer">
          © {new Date().getFullYear()} TutorRush
        </footer>
      </div>
    </div>
  );
}

export default TutorLayout;
