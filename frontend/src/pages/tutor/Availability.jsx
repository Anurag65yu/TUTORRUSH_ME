import { useEffect, useState } from 'react';
import { Power, CheckCircle } from 'lucide-react';
import TutorLayout from '../../layouts/TutorLayout.jsx';
import { api, errorMessage } from '../../services/api.js';

function Availability() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/tutors/profile')
      .then(({ data }) => {
        if (active) setProfile(data.profile);
      })
      .catch((requestError) => {
        if (active) setError(errorMessage(requestError, 'Unable to load your request availability.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const toggleAvailability = async () => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const acceptingRequests = !profile?.acceptingRequests;
      await api.patch('/tutors/profile/accepting-requests', { acceptingRequests });
      setProfile((current) => ({ ...current, acceptingRequests }));
      setNotice(acceptingRequests
        ? 'You are online and can receive matching teaching requests.'
        : 'You are offline and will not receive new requests.');
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to update your request availability.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <TutorLayout>
      <div className="availability-page">
        <div className="availability-header">
          <span className="availability-eyebrow"><Power size={17} /> REQUEST AVAILABILITY</span>
          <h1>Go online when you are free</h1>
          <p>You do not need a weekly schedule. Start or end your online session whenever you choose.</p>
        </div>

        {loading && <div role="status">Loading your request availability...</div>}
        {error && <div className="availability-notice" role="alert">{error}</div>}
        {notice && <div className="availability-notice" role="status"><CheckCircle size={19} />{notice}</div>}

        {!loading && profile && (
          <section className="availability-card">
            <div className="availability-section-heading">
              <div className="availability-heading-icon"><Power size={22} /></div>
              <div>
                <h2>{profile.isCommitted
                  ? 'Committed to an active appointment'
                  : profile.acceptingRequests ? 'You are online' : 'You are offline'}</h2>
                <p>
                  {profile.isCommitted
                    ? 'New requests are hidden until the session and any required payment are complete.'
                    : profile.acceptingRequests
                    ? 'Matching student requests can reach you. Accept only the sessions you want.'
                    : 'Go online to receive requests that match your approved subjects and teaching preferences.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary availability-save-btn"
              onClick={toggleAvailability}
              disabled={saving || (
                profile.isCommitted && !profile.acceptingRequests
              )}
            >
              <Power size={18} />
              {saving
                ? 'Updating...'
                : profile.isCommitted && !profile.acceptingRequests
                  ? 'Active appointment'
                  : profile.acceptingRequests ? 'Go offline' : 'Start accepting requests'}
            </button>
          </section>
        )}
      </div>
    </TutorLayout>
  );
}

export default Availability;
