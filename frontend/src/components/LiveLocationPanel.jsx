import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Navigation, ShieldCheck } from 'lucide-react';
import { api, errorMessage } from '../services/api.js';
import './LiveLocationPanel.css';

const pollIntervalMs = 10000;
const positionUpdateIntervalMs = 10000;
const LocationMap = lazy(() => import('./LocationMap.jsx'));

function LiveLocationPanel({
  appointmentId,
  otherParticipantLabel,
  studentCoordinates = null,
}) {
  const [liveLocation, setLiveLocation] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [savingConsent, setSavingConsent] = useState(false);
  const [travelAction, setTravelAction] = useState('');
  const [clockNow, setClockNow] = useState(null);
  const lastPositionSentAt = useRef(0);

  useEffect(() => {
    const updateClock = () => setClockNow(Date.now());
    updateClock();
    const interval = window.setInterval(updateClock, pollIntervalMs);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    let active = true;
    let fetching = false;
    const loadLocation = async () => {
      if (fetching) return;
      fetching = true;
      try {
        const { data } = await api.get(`/live-locations/${appointmentId}`);
        if (active) {
          setLiveLocation(data.liveLocation);
          setError('');
        }
      } catch (requestError) {
        if (active) setError(errorMessage(requestError, 'Unable to load session location status.'));
      } finally {
        fetching = false;
        if (active) setLoading(false);
      }
    };
    loadLocation();
    const interval = window.setInterval(loadLocation, pollIntervalMs);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, [appointmentId]);

  useEffect(() => {
    if (
      !liveLocation?.sharing ||
      !liveLocation.trackingWindowOpen ||
      liveLocation.ownRole !== 'tutor'
    ) {
      return undefined;
    }
    if (!navigator.geolocation) return undefined;
    let active = true;
    let watchId;
    const sendPosition = async (position) => {
      const now = Date.now();
      if (!active || now - lastPositionSentAt.current < positionUpdateIntervalMs) return;
      lastPositionSentAt.current = now;
      try {
        await api.post(`/live-locations/${appointmentId}/position`, {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
        });
        if (active) setError('');
      } catch (requestError) {
        if (active) {
          if ([403, 409].includes(requestError.response?.status)) {
            setLiveLocation((current) => current
              ? { ...current, sharing: false, tutorLocation: null }
              : current);
          }
          setError(errorMessage(requestError, 'Unable to share your location.'));
        }
      }
    };
    watchId = navigator.geolocation.watchPosition(
      sendPosition,
      (locationError) => {
        if (!active) return;
        setError(
          locationError.code === locationError.PERMISSION_DENIED
            ? 'Location access is blocked. Allow location access in your browser to share your position.'
            : 'Unable to read your current location. Sharing will resume when GPS is available.'
        );
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    return () => {
      active = false;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [
    appointmentId,
    liveLocation?.ownRole,
    liveLocation?.sharing,
    liveLocation?.trackingWindowOpen,
  ]);

  const changeConsent = async (consent) => {
    setSavingConsent(true);
    setError('');
    try {
      const { data } = await api.post(`/live-locations/${appointmentId}/consent`, { consent });
      setLiveLocation(data.liveLocation);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to update location-sharing consent.'));
    } finally {
      setSavingConsent(false);
    }
  };

  const updateTravel = async (action) => {
    setTravelAction(action);
    setError('');
    try {
      const { data } = await api.post(
        `/live-locations/${appointmentId}/travel/${action}`,
      );
      setLiveLocation(data.liveLocation);
    } catch (requestError) {
      setError(errorMessage(requestError, 'Unable to update travel status.'));
    } finally {
      setTravelAction('');
    }
  };

  if (loading) return <p className="live-location-loading">Loading location-sharing status...</p>;
  if (!liveLocation) {
    return error
      ? <p className="live-location-error" role="alert">{error}</p>
      : null;
  }
  if (liveLocation.ended) {
    return (
      <section className="live-location-panel">
        <p className="live-location-status" role="status">
          Location sharing stopped because this appointment has ended.
        </p>
      </section>
    );
  }

  const ownConsent = liveLocation.ownRole === 'student'
    ? liveLocation.studentConsented
    : liveLocation.tutorConsented;
  const liveMarkers = [
    liveLocation.tutorLocation && {
      ...liveLocation.tutorLocation,
      key: 'tutor-live',
      label: 'Tutor live location',
      kind: 'tutor',
    },
  ].filter(Boolean);
  const tutorUpdatedAt = liveLocation.tutorLocation?.updatedAt
    ? new Date(liveLocation.tutorLocation.updatedAt)
    : null;
  const tutorLocationAgeMs = tutorUpdatedAt && clockNow !== null
    ? clockNow - tutorUpdatedAt.getTime()
    : null;
  const tutorLocationStale = liveLocation.sharing &&
    (!Number.isFinite(tutorLocationAgeMs) || tutorLocationAgeMs > 30_000);
  const hasDestination = Array.isArray(studentCoordinates) &&
    studentCoordinates.length === 2;

  return (
    <section className="live-location-panel">
      <div className="live-location-heading">
        <ShieldCheck size={19} />
        <div>
          <h3>In-person session location</h3>
          <p>With mutual consent, only the tutor shares live location after starting travel. Sharing stops when the tutor arrives or the appointment ends.</p>
        </div>
      </div>
      {error && <p className="live-location-error" role="alert">{error}</p>}
      <div className="live-location-consent">
        <span>
          You: {ownConsent ? 'sharing consent given' : 'not sharing'}
          {' · '}
          {otherParticipantLabel}: {
            (liveLocation.ownRole === 'student'
              ? liveLocation.tutorConsented
              : liveLocation.studentConsented)
              ? 'consent given'
              : 'waiting for consent'
          }
        </span>
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => changeConsent(!ownConsent)}
          disabled={savingConsent}
        >
          {savingConsent
            ? 'Saving...'
            : ownConsent ? 'Stop sharing' : 'Agree to share location'}
        </button>
      </div>
      {liveLocation.studentConsented && liveLocation.tutorConsented && (
        <p className="live-location-status" role="status">
          {!liveLocation.trackingWindowOpen
            ? liveLocation.travelStarted && !liveLocation.arrived
              ? 'The travel-sharing window is closed. Mark your arrival to end the travel status.'
              : 'Location sharing is available from three hours before the session.'
            : liveLocation.arrived
              ? 'The tutor has arrived. Live location sharing has stopped.'
              : liveLocation.travelStarted
                ? 'The tutor is travelling. Their live location is shared for this appointment.'
                : 'Both participants agreed. Waiting for the tutor to start travel.'}
        </p>
      )}
      {liveLocation.ownRole === 'tutor' &&
        liveLocation.studentConsented &&
        liveLocation.tutorConsented &&
        liveLocation.trackingWindowOpen &&
        !liveLocation.travelStarted && (
          <button
            type="button"
            className="btn btn-primary live-location-travel-button"
            onClick={() => updateTravel('start')}
            disabled={Boolean(travelAction)}
          >
            <Navigation size={16} />
            {travelAction === 'start' ? 'Starting travel...' : 'Start travel and share location'}
          </button>
        )}
      {liveLocation.ownRole === 'tutor' &&
        liveLocation.travelStarted &&
        !liveLocation.arrived && (
          <button
            type="button"
            className="btn btn-primary live-location-travel-button"
            onClick={() => updateTravel('arrive')}
            disabled={Boolean(travelAction)}
          >
            <CheckCircle2 size={16} />
            {travelAction === 'arrive' ? 'Recording arrival...' : 'Mark arrived'}
          </button>
        )}
      {liveLocation.sharing && (
        <p className="live-location-status" role="status">
          {!liveLocation.tutorLocation
            ? 'Tutor location is not available yet. Waiting for a GPS update.'
            : tutorLocationStale
              ? `Tutor location is stale. Last update: ${tutorUpdatedAt.toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
              })}.`
              : `Tutor location last updated ${tutorUpdatedAt.toLocaleTimeString([], {
                hour: 'numeric',
                minute: '2-digit',
                second: '2-digit',
              })}.`}
        </p>
      )}
      {(hasDestination || liveMarkers.length > 0) && (
        <Suspense fallback={<p>Loading map...</p>}>
          <LocationMap
            studentCoordinates={studentCoordinates}
            studentLabel="Student destination"
            liveLocations={liveMarkers}
          />
        </Suspense>
      )}
      {liveLocation.sharing && (
        <>
          {liveLocation.ownRole === 'tutor' && !navigator.geolocation && (
            <p className="live-location-error" role="alert">
              This browser does not support live location sharing.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export default LiveLocationPanel;
