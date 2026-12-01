import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './LocationMap.css';

const markerIcons = {
  student: L.divIcon({
    className: 'location-map-marker location-map-marker-student',
    html: 'S',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  }),
  tutor: L.divIcon({
    className: 'location-map-marker location-map-marker-tutor',
    html: 'T',
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  }),
};

const emptyArray = [];

function LocationMap({
  studentCoordinates,
  studentLabel = 'Your location',
  tutors = emptyArray,
  liveLocations = emptyArray,
  selectable = false,
  onSelectCoordinates,
}) {
  const mapElement = useRef(null);
  const mapInstance = useRef(null);
  const markers = useMemo(() => {
    const points = [];
    if (studentCoordinates?.length === 2) {
      points.push({
        key: 'student-destination',
        coordinates: studentCoordinates,
        label: studentLabel,
        kind: 'student',
      });
    }
    tutors.forEach((tutor) => {
      if (tutor.approximateCoordinates?.length === 2) {
        points.push({
          key: tutor._id,
          coordinates: tutor.approximateCoordinates,
          label: `${tutor.userId?.name || 'Tutor'} (approximate area)`,
          kind: 'tutor',
        });
      }
    });
    liveLocations.forEach((location) => {
      const coordinates = location?.point?.coordinates;
      if (coordinates?.length === 2) {
        points.push({
          key: location.key,
          coordinates,
          label: location.label,
          kind: location.kind,
        });
      }
    });
    return points;
  }, [studentCoordinates, studentLabel, tutors, liveLocations]);

  const tileUrl = import.meta.env.VITE_MAP_TILE_URL ||
    'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

  useEffect(() => {
    if (!mapElement.current) return undefined;
    const map = L.map(mapElement.current, { scrollWheelZoom: false })
      .setView([20.5937, 78.9629], 5);
    L.tileLayer(tileUrl, {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    mapInstance.current = map;
    return () => {
      mapInstance.current = null;
      map.remove();
    };
  }, [tileUrl]);

  useEffect(() => {
    const map = mapInstance.current;
    if (!map || (!markers.length && !selectable)) return undefined;
    const handleSelect = event => {
      onSelectCoordinates?.({
        type: 'Point',
        coordinates: [event.latlng.lng, event.latlng.lat],
      });
    };
    if (selectable) map.on('click', handleSelect);
    if (!markers.length) {
      map.setView([20.5937, 78.9629], 5);
      return () => {
        if (selectable) map.off('click', handleSelect);
      };
    }
    const markerLayer = L.featureGroup(markers.map((marker) => {
      const popup = document.createElement('span');
      popup.textContent = marker.label;
      return L.marker(
        [marker.coordinates[1], marker.coordinates[0]],
        { icon: markerIcons[marker.kind] || markerIcons.tutor }
      ).bindPopup(popup);
    })).addTo(map);
    const bounds = markerLayer.getBounds();
    if (markers.length > 1) {
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 13 });
    } else {
      map.setView(bounds.getCenter(), 14);
    }
    return () => {
      markerLayer.remove();
      if (selectable) map.off('click', handleSelect);
    };
  }, [markers, onSelectCoordinates, selectable]);

  if (!markers.length && !selectable) return null;
  return (
    <div
      className={`location-map${selectable ? ' location-map-selectable' : ''}`}
      role="region"
      aria-label={selectable ? 'Map preview; click to select location' : 'Tutor and session locations map'}
    >
      <div ref={mapElement} className="location-map-canvas" />
    </div>
  );
}

export default LocationMap;
