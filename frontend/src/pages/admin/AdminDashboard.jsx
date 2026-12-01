import { useEffect, useState } from 'react';
import {
  Users,
  GraduationCap,
  CalendarCheck,
  IndianRupee,
  UserCheck,
  Clock,
  ShieldCheck,
  ArrowRight,
  CheckCircle,
  AlertCircle,
  TrendingUp,
  Activity,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import AdminLayout from '../../layouts/AdminLayout.jsx';
import { api, errorMessage } from '../../services/api.js';

function AdminDashboard() {
  const [overview, setOverview] = useState(null);
  const [activities, setActivities] = useState([]);
  const [recentAppointments, setRecentAppointments] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const pendingVerifications = overview?.stats.pendingTutors ?? 0;
  const verifiedTutors = overview?.stats.approvedTutors ?? 0;

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/admin/overview'),
      api.get('/admin/tutors', { params: { status: 'SUBMITTED', limit: 5 } }),
    ])
      .then(([overviewResponse, tutorsResponse]) => {
        if (!active) return;
        setOverview(overviewResponse.data);
        setRecentAppointments(overviewResponse.data.recentAppointments);
        setActivities(tutorsResponse.data.tutors.map((tutor) => ({
          id: tutor._id,
          name: tutor.userId?.name || 'Tutor',
          qualification: tutor.qualifications?.[0]?.title || 'Qualification not provided',
          date: new Date(tutor.createdAt).toLocaleDateString('en-IN'),
          status: 'pending',
        })));
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load the admin overview.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const stats = [
    {
      title: 'Total Students',
      value: overview?.stats.students ?? '—',
      description: 'Registered student accounts',
      icon: Users,
      className: 'students',
    },
    {
      title: 'Registered Tutors',
      value: overview?.stats.tutors ?? '—',
      description: 'Tutor profiles on the platform',
      icon: GraduationCap,
      className: 'tutors',
    },
    {
      title: 'Total Appointments',
      value: overview?.stats.appointments ?? '—',
      description: 'Appointments requested',
      icon: CalendarCheck,
      className: 'appointments',
    },
    {
      title: 'Completed Appointments',
      value: overview?.stats.completedAppointments ?? '—',
      description: 'Completed learning sessions',
      icon: IndianRupee,
      className: 'revenue',
    },
  ];

  return (
    <AdminLayout>
      <div className="admin-dashboard">
        <div className="admin-dashboard-heading">
          <div>
            <span className="admin-eyebrow">ADMINISTRATION</span>
            <h1>Dashboard Overview</h1>
            <p>
              Monitor TutorRush activity and manage the learning
              platform from one place.
            </p>
          </div>

          <div className="admin-dashboard-date">
            <Activity size={17} />
            <span>Platform overview</span>
          </div>
        </div>

        <div className="admin-welcome-banner">
          <div className="admin-welcome-icon">
            <ShieldCheck size={28} />
          </div>

          {error && (
            <div className="admin-dashboard-message" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}
          {loading && (
            <div className="admin-dashboard-message" role="status">
              Loading platform data...
            </div>
          )}

          <div>
            <h2>Welcome to TutorRush Admin</h2>
            <p>
              Review tutor credentials, monitor appointments, and help
              maintain a reliable learning community.
            </p>
          </div>

          <Link
            to="/admin/verification"
            className="admin-welcome-link"
          >
            Review Tutors
            <ArrowRight size={17} />
          </Link>
        </div>

        <div className="admin-stats-grid">
          {stats.map((stat) => {
            const Icon = stat.icon;

            return (
              <div className="admin-stat-card" key={stat.title}>
                <div className={`admin-stat-icon ${stat.className}`}>
                  <Icon size={23} />
                </div>

                <div className="admin-stat-content">
                  <span>{stat.title}</span>
                  <strong>{stat.value}</strong>
                  <small>{stat.description}</small>
                </div>

                <TrendingUp
                  className="admin-stat-trend"
                  size={17}
                />
              </div>
            );
          })}
        </div>

        <div className="admin-dashboard-grid">
          <section className="admin-panel">
            <div className="admin-panel-heading">
              <div>
                <h2>Tutor Verification Activity</h2>
                <p>Review submitted tutor credentials.</p>
              </div>

              <Link
                to="/admin/verification"
                className="admin-view-all"
              >
                View all
                <ArrowRight size={15} />
              </Link>
            </div>

            <div className="admin-verification-summary">
              <div>
                <Clock size={18} />
                <span>Pending</span>
                <strong>{pendingVerifications}</strong>
              </div>

              <div>
                <CheckCircle size={18} />
                <span>Verified</span>
                <strong>{verifiedTutors}</strong>
              </div>
            </div>

            <div className="admin-activity-list">
              {activities.map((activity) => (
                <div
                  className="admin-activity-item"
                  key={activity.id}
                >
                  <div className="admin-activity-avatar">
                    {activity.name
                      .split(' ')
                      .map((part) => part[0])
                      .join('')
                      .slice(0, 2)}
                  </div>

                  <div className="admin-activity-info">
                    <strong>{activity.name}</strong>
                    <span>{activity.qualification}</span>
                    <small>{activity.date}</small>
                  </div>

                  <div className="admin-activity-actions">
                    <span className="admin-activity-status pending">
                      <Clock size={14} />
                      Pending
                    </span>
                  </div>
                </div>
              ))}
              {!loading && activities.length === 0 && (
                <p>No tutor applications are awaiting review.</p>
              )}
            </div>
          </section>

          <section className="admin-panel">
            <div className="admin-panel-heading">
              <div>
                <h2>Recent Appointments</h2>
                <p>Most recently created appointments.</p>
              </div>

              <span className="admin-live-indicator">
                <span />
                Live data
              </span>
            </div>

            <div className="admin-appointment-list">
              {recentAppointments.map((appointment) => (
                <div className="admin-appointment-item" key={appointment._id}>
                  <div className="admin-appointment-icon">
                    <CalendarCheck size={19} />
                  </div>

                  <div className="admin-appointment-info">
                    <strong>{String(appointment._id).slice(-8).toUpperCase()}</strong>
                    <span>
                      {appointment.studentId?.userId?.name || 'Student'} → {appointment.tutorId?.userId?.name || 'Tutor'}
                    </span>
                    <small>{appointment.requirementId?.subjectId?.name || appointment.requirementId?.customTopic || 'Learning request'}</small>
                  </div>

                  <span
                    className={`admin-appointment-status ${appointment.status.toLowerCase()}`}
                  >
                    {appointment.status}
                  </span>
                </div>
              ))}
              {!loading && recentAppointments.length === 0 && (
                <p>No appointments have been created yet.</p>
              )}
            </div>

            <div className="admin-appointment-footer">
              <AlertCircle size={17} />
              <p>
                Appointment records are loaded from the platform API.
              </p>
            </div>
          </section>
        </div>

        <section className="admin-quick-actions">
          <div className="admin-panel-heading">
            <div>
              <h2>Quick Actions</h2>
              <p>Go directly to common administration tasks.</p>
            </div>
          </div>

          <div className="admin-quick-actions-grid">
            <Link
              to="/admin/verification"
              className="admin-quick-action"
            >
              <div className="admin-quick-action-icon">
                <UserCheck size={23} />
              </div>

              <div>
                <strong>Verify Tutors</strong>
                <span>Review tutor profiles and qualifications</span>
              </div>

              <ArrowRight size={18} />
            </Link>

            <Link
              to="/admin/withdrawals"
              className="admin-quick-action"
            >
              <div className="admin-quick-action-icon">
                <Wallet size={23} />
              </div>

              <div>
                <strong>Review Withdrawals</strong>
                <span>Review tutor UPI and bank payout requests</span>
              </div>

              <ArrowRight size={18} />
            </Link>

            <Link
              to="/admin/sessions"
              className="admin-quick-action"
            >
              <div className="admin-quick-action-icon">
                <Activity size={23} />
              </div>

              <div>
                <strong>Session Monitoring</strong>
                <span>Review live sessions and session history</span>
              </div>

              <ArrowRight size={18} />
            </Link>

            <div className="admin-quick-action disabled">
              <div className="admin-quick-action-icon">
                <Users size={23} />
              </div>

              <div>
                <strong>Manage Users</strong>
                <span>Planned for a future version</span>
              </div>
            </div>

            <div className="admin-quick-action disabled">
              <div className="admin-quick-action-icon">
                <CalendarCheck size={23} />
              </div>

              <div>
                <strong>Manage Appointments</strong>
                <span>Planned for a future version</span>
              </div>
            </div>
          </div>
        </section>

      </div>
    </AdminLayout>
  );
}

export default AdminDashboard;