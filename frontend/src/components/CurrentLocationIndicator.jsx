import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, MapPin, LocateFixed } from 'lucide-react';
import {
  clearCurrentLocation,
  getCurrentLocationFix,
  getSavedCurrentLocation,
  saveCurrentLocation,
} from '../services/location.js';
import { api, errorMessage } from '../services/api.js';

const LOCATION_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

function CurrentLocationIndicator({ audience = 'student' }) {
  const [location, setLocation] = useState(() => getSavedCurrentLocation());
  const [status, setStatus] = useState(location ? 'ready' : 'loading');
  const [error, setError] = useState('');

  const lookupLocationName = useCallback(async (currentLocation) => {
    const [longitude, latitude] = currentLocation.coordinates.coordinates;
    const { data } = await api.get('/locations/reverse-geocode', {
      params: { latitude, longitude },
    });
    return {
      ...currentLocation,
      city: data.city,
      address: data.address,
      nameUnavailable: false,
    };
  }, []);

  const captureLocation = useCallback(async () => {
    setStatus('loading');
    setError('');
    try {
      const currentLocation = await getCurrentLocationFix();
      let namedLocation = currentLocation;
      try {
        namedLocation = await lookupLocationName(currentLocation);
      } catch (locationError) {
        namedLocation = { ...currentLocation, nameUnavailable: true };
        setError(`Location found, but its area name could not be loaded. ${errorMessage(locationError)}`);
      }
      saveCurrentLocation(namedLocation);
      setLocation(namedLocation);
      setStatus('ready');
    } catch (locationError) {
      clearCurrentLocation();
      setLocation(null);
      setError(locationError.message);
      setStatus('unavailable');
    }
  }, [lookupLocationName]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!getSavedCurrentLocation()) captureLocation();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [captureLocation]);

  useEffect(() => {
    const interval = window.setInterval(captureLocation, LOCATION_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [captureLocation]);

  useEffect(() => {
    const handleLocationUpdate = (event) => {
      const updatedLocation = event.detail || getSavedCurrentLocation();
      setLocation(updatedLocation);
      setStatus(updatedLocation ? 'ready' : 'unavailable');
    };
    window.addEventListener('tutorrush:location-updated', handleLocationUpdate);
    return () => window.removeEventListener('tutorrush:location-updated', handleLocationUpdate);
  }, []);

  useEffect(() => {
    if (!location || location.city || location.nameUnavailable || status === 'loading') return undefined;
    let active = true;
    lookupLocationName(location)
      .then((namedLocation) => {
        if (!active) return;
        saveCurrentLocation(namedLocation);
        setLocation(namedLocation);
        setError('');
      })
      .catch((locationError) => {
        if (!active) return;
        const unavailableLocation = { ...location, nameUnavailable: true };
        saveCurrentLocation(unavailableLocation);
        setLocation(unavailableLocation);
        setError(`Location is set, but its area name could not be loaded. ${errorMessage(locationError)}`);
      })
    return () => { active = false; };
  }, [location, lookupLocationName, status]);

  return (
    <div className={`current-location-indicator current-location-${status}`}>
      <button
        type="button"
        className="current-location-button"
        onClick={captureLocation}
        disabled={status === 'loading'}
        aria-label={status === 'ready' ? 'Refresh current location' : 'Set current location'}
        title={error || (status === 'ready'
        ? location?.address || (audience === 'student'
            ? 'Your current location is used to find available tutors nearby. It stays in this browser session.'
          : 'Your current location is kept in this browser session and used for location-aware teaching features.')
          : 'Allow browser location access to enable location-aware features.')}
      >
        <span className="current-location-icon">
          {status === 'loading'
            ? <LoaderCircle size={18} className="current-location-spinner" />
            : status === 'ready'
              ? <MapPin size={18} />
              : <LocateFixed size={18} />}
        </span>
        <span className="current-location-copy">
          <strong>
            {status === 'ready'
              ? location?.city || 'Location set'
              : status === 'loading' ? 'Locating…' : 'Set location'}
          </strong>
          <small>
            {status === 'ready'
              ? audience === 'student' ? 'Nearby tutors' : 'Session only'
              : 'For nearby services'}
          </small>
        </span>
        {status === 'ready' && <span className="current-location-dot" aria-hidden="true" />}
      </button>
      {error && <span className="current-location-error" role="status">{error}</span>}
    </div>
  );
}

export default CurrentLocationIndicator;
