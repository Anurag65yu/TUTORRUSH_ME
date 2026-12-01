const CURRENT_LOCATION_KEY = 'tutorrush.currentLocation';
const LOCATION_UPDATED_EVENT = 'tutorrush:location-updated';
const maximumFixAgeMs = 5 * 60 * 1000;

function getSavedCurrentLocation() {
  const rawLocation = sessionStorage.getItem(CURRENT_LOCATION_KEY);
  if (!rawLocation) return null;

  try {
    const location = JSON.parse(rawLocation);
    const [longitude, latitude] = location.coordinates?.coordinates || [];
    const ageMs = Date.now() - new Date(location.capturedAt).getTime();
    if (
      location.coordinates?.type !== 'Point' ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(ageMs) ||
      ageMs < 0 ||
      ageMs > maximumFixAgeMs
    ) {
      sessionStorage.removeItem(CURRENT_LOCATION_KEY);
      return null;
    }

    return location;
  } catch {
    sessionStorage.removeItem(CURRENT_LOCATION_KEY);
    return null;
  }
}

function saveCurrentLocation(location) {
  sessionStorage.setItem(CURRENT_LOCATION_KEY, JSON.stringify(location));
  window.dispatchEvent(new CustomEvent(LOCATION_UPDATED_EVENT, { detail: location }));
}

function clearCurrentLocation() {
  sessionStorage.removeItem(CURRENT_LOCATION_KEY);
  window.dispatchEvent(new Event(LOCATION_UPDATED_EVENT));
}

const maximumAccuracyMeters = 1000;
const locationFixTimeoutMs = 30_000;

function getCurrentLocationFix() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('This browser does not support location. Enable a location-capable browser or choose online.'));
      return;
    }

    let watchId = null;
    let timeoutId;
    let bestAccuracy = Infinity;
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      callback(value);
    };

    timeoutId = window.setTimeout(() => {
      const accuracyMessage = Number.isFinite(bestAccuracy)
        ? ` The best reading was accurate to about ${Math.round(bestAccuracy)} metres.`
        : '';
      finish(
        reject,
        new Error(`Could not get a GPS fix accurate to ${maximumAccuracyMeters} metres within 30 seconds.${accuracyMessage} Retry outdoors or choose online.`)
      );
    }, locationFixTimeoutMs);

    try {
      watchId = navigator.geolocation.watchPosition(
        position => {
          const capturedAt = new Date(position.timestamp);
          const ageMs = Date.now() - capturedAt.getTime();
          const { latitude, longitude, accuracy } = position.coords;
          if (
            !Number.isFinite(capturedAt.getTime()) ||
            ageMs < 0 ||
            ageMs > maximumFixAgeMs ||
            !Number.isFinite(latitude) ||
            latitude < -90 ||
            latitude > 90 ||
            !Number.isFinite(longitude) ||
            longitude < -180 ||
            longitude > 180 ||
            !Number.isFinite(accuracy) ||
            accuracy < 0
          ) {
            return;
          }

          bestAccuracy = Math.min(bestAccuracy, accuracy);
          if (accuracy > maximumAccuracyMeters) return;

          finish(resolve, {
            coordinates: {
              type: 'Point',
              coordinates: [longitude, latitude],
            },
            accuracyMeters: accuracy,
            capturedAt: capturedAt.toISOString(),
          });
        },
        locationError => {
          if (locationError.code === locationError.PERMISSION_DENIED) {
            finish(
              reject,
              new Error('Location permission is denied. Allow location in browser site settings or choose online.')
            );
          }
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: locationFixTimeoutMs }
      );
    } catch (locationError) {
      finish(
        reject,
        new Error(locationError.message || 'Unable to start browser location. Retry or choose online.')
      );
    }
  });
}

export {
  clearCurrentLocation,
  getCurrentLocationFix,
  getSavedCurrentLocation,
  saveCurrentLocation,
};
