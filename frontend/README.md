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
Feature-specific booking, payment, review, and administration screens remain
separate workflows that should be completed against their matching API routes.
