import { HttpError } from "./http.js";

function validateCoordinates(location) {
  const point = location?.coordinates;
  if (point === undefined) return;
  if (
    point?.type !== "Point" ||
    !Array.isArray(point.coordinates) ||
    point.coordinates.length !== 2 ||
    !Number.isFinite(point.coordinates[0]) ||
    point.coordinates[0] < -180 ||
    point.coordinates[0] > 180 ||
    !Number.isFinite(point.coordinates[1]) ||
    point.coordinates[1] < -90 ||
    point.coordinates[1] > 90
  ) {
    throw new HttpError(
      400,
      "location.coordinates must be a valid GeoJSON point in [longitude, latitude] order."
    );
  }
}

function validateFreshLocation(location, capturedAt, now = new Date(), maxAgeMs = 5 * 60_000) {
  validateCoordinates(location);
  const coordinates = location?.coordinates?.coordinates;
  const capturedTime = new Date(capturedAt);
  const ageMs = now.getTime() - capturedTime.getTime();
  if (
    !Array.isArray(coordinates) ||
    !Number.isFinite(capturedTime.getTime()) ||
    ageMs < 0 ||
    ageMs > maxAgeMs
  ) {
    throw new HttpError(
      400,
      "A current browser location fix is required for in-person tutoring."
    );
  }
  return capturedTime;
}

function validateLocationAccuracy(accuracyMeters) {
  if (
    !Number.isFinite(accuracyMeters) ||
    accuracyMeters < 0 ||
    accuracyMeters > 1000
  ) {
    throw new HttpError(
      400,
      "A current GPS fix with accuracy of 1,000 metres or better is required."
    );
  }
}

function distanceMeters(from, to) {
  const radians = value => value * Math.PI / 180;
  const [fromLongitude, fromLatitude] = from;
  const [toLongitude, toLatitude] = to;
  const latitudeDelta = radians(toLatitude - fromLatitude);
  const longitudeDelta = radians(toLongitude - fromLongitude);
  const a = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(fromLatitude)) *
    Math.cos(radians(toLatitude)) *
    Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function validateOfflineAcceptanceLocation(
  tutorFix,
  destinationCoordinates,
  now = new Date()
) {
  validateLocationAccuracy(tutorFix?.accuracyMeters);
  validateFreshLocation(tutorFix, tutorFix?.capturedAt, now);
  if (
    !Array.isArray(destinationCoordinates) ||
    destinationCoordinates.length !== 2 ||
    !destinationCoordinates.every(Number.isFinite) ||
    destinationCoordinates[0] < -180 ||
    destinationCoordinates[0] > 180 ||
    destinationCoordinates[1] < -90 ||
    destinationCoordinates[1] > 90
  ) {
    throw new HttpError(
      409,
      "A verified in-person destination location is required to accept offline tutoring."
    );
  }
  if (
    distanceMeters(
      tutorFix.coordinates.coordinates,
      destinationCoordinates
    ) > 50_000
  ) {
    throw new HttpError(
      409,
      "Your current location is more than 50 km from the student's in-person destination."
    );
  }
}

function approximatePoint(coordinates) {
  const [longitude, latitude] = coordinates;
  const precision = 50;
  return [
    Math.round(longitude * precision) / precision,
    Math.round(latitude * precision) / precision,
  ];
}

export {
  approximatePoint,
  distanceMeters,
  validateCoordinates,
  validateFreshLocation,
  validateLocationAccuracy,
  validateOfflineAcceptanceLocation,
};
