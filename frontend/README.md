# TutorRush Frontend

React + Vite frontend for TutorRush, a topic-based tutoring platform.

The frontend now uses the TutorRush API for registration, email verification,
login, token refresh, logout, password reset, student profiles, and approved
tutor search results.

## Getting started

```bash
npm install
npm run dev      # start the dev server
npm run build    # production build
npm run lint     # run ESLint
npm run preview  # preview the production build
```

Start the backend on port 5000 before using the app locally. Vite proxies
`/api` requests to that port by default, so no browser CORS setup is needed
for local development. Copy `.env.example` to `.env` only when changing the
backend target or deploying the frontend separately.

## Stack

- React 19, React Router 7
- Vite
- lucide-react icons
- axios
- Leaflet for maps

## Nearby recommendations and live location

The browser's built-in Geolocation API supplies coordinates only after a
participant grants permission. Production pages must be served over HTTPS;
students and tutors can still enter a city manually when GPS is unavailable.
The student request location picker attempts a one-time current-location lookup
when opened, fills the city from reverse geocoding, and supports explicit
address searches, an editable area, map pin selection, and a refresh button.
Optional continuous GPS updates run only while that request form is open and the
user enables them; they stop on navigation or permission denial. Coordinate
lookups go to the configured reverse-geocoding provider, but the form does not
share live location with tutors. The tutor profile's saved tutoring area remains
separate from current GPS position.
Nearby recommendations display approximate tutor map pins. Driving ETAs require
the backend's `OSRM_BASE_URL` to point to an authorized OSRM service and do not
include live traffic.

Maps use OpenStreetMap tiles with attribution by default. The default tile
service is intended for development and compliant low-volume usage, not
unlimited production traffic. Set the public build-time `VITE_MAP_TILE_URL`
environment variable to a permitted tile URL template or your own tile host
when deploying. Do not put private credentials in a `VITE_` variable.

Precise live location is limited to confirmed in-person appointments, begins within
30 minutes of the scheduled start, and requires consent from both participants.
Either participant can stop sharing; positions are deleted on withdrawal,
cancellation, or session completion, and otherwise expire 24 hours after the
scheduled end.

## Structure

```
src/
  components/  Navbar, Footer, route guard
  context/     session-aware authentication state
  layouts/     MainLayout
  pages/       public, auth, student, tutor, and admin views
  services/    API client with access-token refresh
```

## Status

The primary authentication and student discovery/profile flows are connected.
Feature-specific appointment, payment, review, and administration screens remain
separate workflows that should be completed against their matching API routes.
