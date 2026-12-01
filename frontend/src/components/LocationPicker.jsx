import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  LocateFixed,
  LoaderCircle,
  MapPin,
  Radio,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api, errorMessage } from '../services/api.js';
import './LocationPicker.css';

const LocationMap = lazy(() => import('./LocationMap.jsx'));
const minimumGeocodeMoveMeters = 100;
const minimumGeocodeIntervalMs = 30000;

function distanceMeters(first, second) {
  const radians = value => value * Math.PI / 180;
  const latitudeDelta = radians(second[1] - first[1]);
  const longitudeDelta = radians(second[0] - first[0]);
  const term = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(first[1])) *
    Math.cos(radians(second[1])) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(term), Math.sqrt(1 - term));
}

function LocationPicker({
  value,
  coordinates,
  onAddressChange,
  onCoordinatesChange,
  onGpsFixChange,
  autoDetect = true,
  requireGps = false,
  label = 'Where should tutors meet you?',
}) {
  const [readableAddress, setReadableAddress] = useState('');
  const [locationError, setLocationError] = useState('');
  const [locationStatus, setLocationStatus] = useState(autoDetect ? 'loading' : 'idle');
  const [updatingContinuously, setUpdatingContinuously] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState([]);
  const [locationSource, setLocationSource] = useState('manual');
  const watchId = useRef(null);
  const active = useRef(true);
  const lastGeocoded = useRef(null);
  const periodicReverseAllowed = useRef(false);

  const reverseGeocode = useCallback(async point => {
    lastGeocoded.current = {
      coordinates: point.coordinates,
      timestamp: Date.now(),
    };
    try {
      const { data } = await api.get('/locations/reverse-geocode', {
        params: {
          latitude: point.coordinates[1],
          longitude: point.coordinates[0],
        },
      });
      if (!active.current) return;
      setReadableAddress(data.address);
      periodicReverseAllowed.current = data.periodicReverseAllowed;
      if (data.city) onAddressChange(data.city);
      lastGeocoded.current = {
        coordinates: point.coordinates,
        timestamp: Date.now(),
      };
    } catch (requestError) {
      if (active.current) {
        setLocationError(errorMessage(
          requestError,
          'Could not read an address for this point. You can enter your area manually.'
        ));
      }
    } finally {
      if (active.current) setGeocoding(false);
    }
  }, [onAddressChange]);

  const applyPosition = useCallback((position, shouldResolveAddress = true) => {
    if (!active.current) return;
    if (
      !Number.isFinite(position.coords.accuracy) ||
      position.coords.accuracy < 0 ||
      position.coords.accuracy > 1000
    ) {
      onCoordinatesChange(null);
      onGpsFixChange?.(null);
      setLocationStatus('unavailable');
      setLocationError('GPS accuracy is not sufficient for an in-person session. Retry when the signal improves or choose Online.');
      return;
    }
    const point = {
      type: 'Point',
      coordinates: [position.coords.longitude, position.coords.latitude],
    };
    onCoordinatesChange(point);
    onGpsFixChange?.({
      capturedAt: new Date(position.timestamp).toISOString(),
      accuracyMeters: position.coords.accuracy,
    });
    setLastUpdatedAt(new Date());
    setLocationStatus('located');
    setLocationSource('gps');
    setLocationError('');
    if (shouldResolveAddress) {
      setGeocoding(true);
      reverseGeocode(point);
    }
  }, [onCoordinatesChange, onGpsFixChange, reverseGeocode]);

  const detectLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationStatus('unavailable');
      setLocationError(requireGps
        ? 'This browser does not support GPS location. Choose Online to continue.'
        : 'This browser does not support location. Enter an area or choose a map point instead.');
      return;
    }
    setLocationStatus('loading');
    setLocationError('');
    navigator.geolocation.getCurrentPosition(
      position => {
        if (active.current) applyPosition(position);
      },
      locationErrorResult => {
        if (!active.current) return;
        setLocationStatus('manual');
        setLocationError(
          locationErrorResult.code === locationErrorResult.PERMISSION_DENIED
            ? requireGps
              ? 'Location permission is off. Allow access in browser settings, retry, or choose Online.'
              : 'Location permission is off. Allow access in browser settings or enter your area manually.'
            : requireGps
              ? 'Could not get a GPS fix. Retry when available or choose Online.'
              : 'Could not get a GPS fix. Try refreshing or select your location on the map.'
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 }
    );
  }, [applyPosition, requireGps]);

  useEffect(() => {
    active.current = true;
    if (!autoDetect) {
      return () => { active.current = false; };
    }
    const timer = window.setTimeout(detectLocation, 0);
    return () => {
      window.clearTimeout(timer);
      active.current = false;
    };
  }, [autoDetect, detectLocation]);

  useEffect(() => () => {
    if (watchId.current !== null) {
      navigator.geolocation?.clearWatch(watchId.current);
    }
  }, []);

  const toggleContinuousUpdates = () => {
    if (watchId.current !== null) {
      navigator.geolocation.clearWatch(watchId.current);
      watchId.current = null;
      setUpdatingContinuously(false);
      return;
    }
    if (!navigator.geolocation) {
      setLocationError('This browser does not support continuous location updates.');
      return;
    }
    setLocationError('');
    setUpdatingContinuously(true);
    watchId.current = navigator.geolocation.watchPosition(
      position => {
        const next = [position.coords.longitude, position.coords.latitude];
        const previous = lastGeocoded.current;
        const movedEnough = !previous ||
          distanceMeters(previous.coordinates, next) >= minimumGeocodeMoveMeters;
        const waitedLongEnough = !previous ||
          Date.now() - previous.timestamp >= minimumGeocodeIntervalMs;
        applyPosition(
          position,
          periodicReverseAllowed.current && movedEnough && waitedLongEnough
        );
      },
      locationErrorResult => {
        setLocationError(
          locationErrorResult.code === locationErrorResult.PERMISSION_DENIED
            ? 'Location permission was turned off. Updates have stopped.'
            : 'GPS updates paused. They will resume when your device reports a location.'
        );
        if (locationErrorResult.code === locationErrorResult.PERMISSION_DENIED) {
          navigator.geolocation.clearWatch(watchId.current);
          watchId.current = null;
          setUpdatingContinuously(false);
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
  };

  const handleAddressChange = event => {
    if (watchId.current !== null) {
      navigator.geolocation?.clearWatch(watchId.current);
      watchId.current = null;
      setUpdatingContinuously(false);
    }
    onAddressChange(event.target.value);
    onCoordinatesChange(null);
    onGpsFixChange?.(null);
    setReadableAddress('');
    setSearchResults([]);
    setLocationStatus('manual');
    setLocationSource('manual');
  };

  const searchAddresses = async () => {
    if (value.trim().length < 3) {
      setLocationError('Enter at least 3 characters to search for an address.');
      return;
    }
    setSearching(true);
    setLocationError('');
    try {
      const { data } = await api.get('/locations/search', {
        params: { query: value.trim() },
      });
      if (!active.current) return;
      setSearchResults(data.locations);
      if (!data.locations.length) {
        setLocationError('No matching addresses were found. Try a nearby area or choose the map.');
      }
    } catch (requestError) {
      if (active.current) {
        setLocationError(errorMessage(requestError, 'Address search is unavailable. You can choose a map point.'));
      }
    } finally {
      if (active.current) setSearching(false);
    }
  };

  const chooseSearchResult = useCallback((result) => {
    onCoordinatesChange(result.coordinates);
    onAddressChange(result.city || result.address.slice(0, 100));
    setReadableAddress(result.address);
    setLocationStatus('located');
    setLocationSource('search');
    setLocationError('');
    setSearchResults([]);
    setLastUpdatedAt(new Date());
    lastGeocoded.current = {
      coordinates: result.coordinates.coordinates,
      timestamp: Date.now(),
    };
    onGpsFixChange?.(null);
  }, [onAddressChange, onCoordinatesChange, onGpsFixChange]);

  const selectMapLocation = useCallback((point) => {
    if (watchId.current !== null) {
      navigator.geolocation?.clearWatch(watchId.current);
      watchId.current = null;
      setUpdatingContinuously(false);
    }
    onCoordinatesChange(point);
    onGpsFixChange?.(null);
    setLocationStatus('located');
    setLocationSource('map');
    setLocationError('');
    setGeocoding(true);
    reverseGeocode(point);
  }, [onCoordinatesChange, onGpsFixChange, reverseGeocode]);

  const pointCoordinates = coordinates?.coordinates || null;

  return (
    <section className="location-picker" aria-labelledby="location-picker-title">
      <div className="location-picker-header">
        <span className="location-picker-icon"><MapPin size={19} /></span>
        <div>
          <h2 id="location-picker-title">{label}</h2>
          <p>{requireGps
            ? 'In-person tutoring needs a recent GPS fix. Your browser asks permission only when you select the location button.'
            : 'Use your current position, refresh it later, or choose a point on the map.'}</p>
        </div>
      </div>

      {!requireGps && <div className="location-picker-search-row">
        <label className="location-picker-search">
          <MapPin size={18} aria-hidden="true" />
          <span className="sr-only">Meeting city or area</span>
          <input
            type="text"
            value={value}
            onChange={handleAddressChange}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                searchAddresses();
              }
            }}
            placeholder="Search an address or enter a city / area"
            autoComplete="street-address"
            required
          />
          {(geocoding || searching) && <LoaderCircle className="location-picker-spinner" size={18} />}
        </label>
        <button
          type="button"
          className="location-picker-search-button"
          onClick={searchAddresses}
          disabled={searching || value.trim().length < 3}
          aria-label="Search addresses"
        >
          <Search size={18} />
          <span>Search</span>
        </button>
      </div>}

      {!requireGps && searchResults.length > 0 && (
        <div className="location-picker-results" aria-label="Address search results">
          {searchResults.map((result, index) => (
            <button
              type="button"
              key={`${result.coordinates.coordinates.join(',')}-${index}`}
              onClick={() => chooseSearchResult(result)}
            >
              <MapPin size={16} />
              <span>
                <strong>{result.city || 'Selected area'}</strong>
                <small>{result.address}</small>
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="location-picker-actions">
        <button
          type="button"
          className="location-picker-primary"
          onClick={detectLocation}
          disabled={locationStatus === 'loading'}
        >
          {locationStatus === 'loading'
            ? <LoaderCircle className="location-picker-spinner" size={17} />
            : <LocateFixed size={17} />}
          {locationStatus === 'loading'
            ? 'Finding location...'
            : requireGps ? 'Use my current location' : 'Refresh current location'}
        </button>
        {!requireGps && <button
          type="button"
          className={`location-picker-watch${updatingContinuously ? ' is-active' : ''}`}
          onClick={toggleContinuousUpdates}
          aria-pressed={updatingContinuously}
        >
          <Radio size={17} />
          {updatingContinuously ? 'Live updates on · Stop' : 'Keep updated while this page is open'}
        </button>}
      </div>

      <div className="location-picker-address" aria-live="polite">
        {readableAddress ? (
          <>
            <span className="location-picker-address-label">
              <MapPin size={14} />
              {locationSource === 'gps' && updatingContinuously
                ? 'Current GPS · address from last lookup'
                : locationSource === 'gps'
                ? 'Current location'
                : locationSource === 'search'
                  ? 'Search result'
                  : locationSource === 'map'
                    ? 'Selected map location'
                    : 'Entered address'}
            </span>
            <p>{readableAddress}</p>
          </>
        ) : (
          <p className="location-picker-hint">
            {locationStatus === 'loading'
              ? 'Getting your location...'
              : 'Your address will appear here. You can edit it or select the map.'}
          </p>
        )}
      </div>

      {lastUpdatedAt && (
        <p className="location-picker-updated">
          <RefreshCw size={13} />
          Location refreshed at {lastUpdatedAt.toLocaleTimeString([], {
            hour: 'numeric',
            minute: '2-digit',
          })}
        </p>
      )}
      <p className="location-picker-privacy">
        {requireGps
          ? 'Your current position is used as the in-person meeting destination and to find nearby tutors. It is not shared live; travel sharing requires separate consent after a appointment is accepted.'
          : 'Coordinates are used for map and address lookup, and are not shared live with tutors from this form.'}
      </p>

      {locationError && <p className="location-picker-error" role="status">{locationError}</p>}

      {!requireGps && <Suspense fallback={<div className="location-picker-map-placeholder">Loading map preview...</div>}>
        <LocationMap
          studentCoordinates={pointCoordinates}
          selectable
          onSelectCoordinates={selectMapLocation}
        />
      </Suspense>}
      {!requireGps && <p className="location-picker-map-help">Tap the map to move your meeting point. The pin uses your exact selected point.</p>}
    </section>
  );
}

export default LocationPicker;
