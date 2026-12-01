# TutorRush

TutorRush is a topic-based tutor discovery and learning platform. Students can discover tutors, create learning requirements, and arrange learning sessions. Tutors can apply, provide verification documents, manage their teaching profile, and handle appointments.

**Production website:** https://tutorrush.me  
**API:** https://api.tutorrush.me  
**Repository:** https://github.com/Anurag65yu/TUTORRUSH_ME

---

## Contents

- [Technology](#technology)
- [Repository structure](#repository-structure)
- [Main features](#main-features)
- [Authentication and account management](#authentication-and-account-management)
- [Tutor application and verification](#tutor-application-and-verification)
- [Profile navigation and profile photos](#profile-navigation-and-profile-photos)
- [Storage and privacy](#storage-and-privacy)
- [Local development](#local-development)
- [Environment configuration](#environment-configuration)
- [Deployment](#deployment)
- [Useful commands](#useful-commands)
- [Documentation](#documentation)

## Technology

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite, React Router |
| Backend | Node.js (ES modules), Express 5 |
| Database | MongoDB with Mongoose |
| Authentication | Email/password, Google Sign-In, access and refresh tokens |
| Document and photo storage | Supabase Storage |
| Email | Resend integration |
| Payments | Razorpay integration (configure credentials and webhook before enabling live payments) |
| Maps and location | Browser Geolocation, Leaflet/OpenStreetMap, optional OSRM routing |
| Hosting | Render |

## Repository structure

```text
TUTORRUSH_ME/
├── backend/
│   ├── API.md
│   ├── app.js
│   ├── server.js
│   ├── config/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── scripts/
│   └── utils/
└── frontend/
    ├── README.md
    ├── index.html
    └── src/
        ├── components/
        ├── context/
        ├── layouts/
        ├── pages/
        └── services/
```

## Main features

### Student
- Student registration and sign-in with email/password or Google.
- Student profile and learning preferences.
- Subject/topic catalogue and learning requirements.
- Tutor discovery and tutor profile viewing.
- Appointment booking and notifications.
- Online and offline learning workflows.
- Session, payment, review, and appointment history where supported by the configured services.

### Tutor
- Tutor registration and application workflow.
- Tutor profile, subjects/topics, teaching mode, and qualifications.
- Required identity and qualification document submission for verification.
- Application status and verification workflow.
- Appointment requests, availability, session management, and related tutor dashboard tools.

### Platform
- Student and tutor role-aware pages.
- Account and profile management.
- Email notifications through the configured email provider.
- Admin verification tools.
- Location-aware tutor discovery and offline-session travel/location features.

## Authentication and account management

### Google Sign-In
Google Sign-In is supported alongside the existing email/password authentication.

- Google ID tokens are verified by the backend.
- A user's selected role (Student or Tutor) is respected during registration.
- Returning Google users sign into their existing linked account and retain their role.
- Google account linking uses the verified Google identity; Google credentials and client secrets must never be placed in frontend source code.

Configure the Google OAuth web client with the production website origins and your local development origin. Set the same OAuth **Client ID** in the frontend and backend environments as required by the API/authentication setup. Only the public Client ID belongs in a `VITE_*` frontend variable; never expose a client secret or service-role key.

### Delete Account
Account deletion is available from the account/profile settings.

- Email/password accounts can confirm deletion using their current password.
- Google-only accounts can confirm with Google.
- Google confirmation is checked by the backend and must match the account being deleted; the confirmation token is time-limited.
- A final confirmation is required because deletion is permanent.
- Account deletion deactivates the account and clears its linked Google identity.
- The account deletion flow retains completed appointment/payment records as required for platform records, with identifying details removed according to the account deletion logic. Resolve active appointments and refunds before deleting.

The student account deletion flow was tested by the user and reported working. Tutor account deletion is available through the shared account flow; verify it with a test account before relying on it.

## Tutor application and verification

The tutor application was redesigned as a guided, complete application rather than unrelated document pop-ups interrupting the form.

### Form order and behavior
The application is organized so applicants can complete their information in a clear order:

1. Personal information (name, email, phone, and teaching city/service area).
2. Professional profile (teaching experience and professional introduction).
3. Teaching preferences (online, offline, or both).
4. Subject/topic selection and subject-related expertise.
5. Qualification information and the related qualification document.
6. Government-issued identity proof.

The application does not ask the tutor to set a price as part of this application form. Pricing is handled separately from the application.

The applicant must complete the required information and provide both required document types before submitting the application. The qualification document should support the subject/qualification the applicant claims. The government ID is for identity verification. Uploaded documents are reviewed by the tutor-verification process; uploading a document does not itself mean that the tutor is approved.

A tutor can use the Delete Account action from the application page if they decide not to continue. The account can be deleted without first submitting the tutor application.

## Profile navigation and profile photos

### Top-right profile shortcut
The account avatar in the top-right header is a clickable profile shortcut.

- Student: opens the student profile.
- Approved tutor: opens the tutor profile.
- Tutor with an unfinished draft: opens the tutor application.
- Tutor with an application status that still needs attention: opens the tutor dashboard/status area.

The header avatar displays the user's profile image when one is available, otherwise it displays initials.

### Optional profile photo
Profile photos are optional. A user does not need to upload a photo during signup, Google sign-in, or tutor application submission.

- Google profile picture is used as the default image when available.
- Users can upload a custom photo later from their profile/application.
- Uploading a custom photo replaces the displayed Google photo.
- Removing the custom photo returns to the Google photo when available, otherwise initials are shown.
- Supported formats: JPEG/JPG, PNG, WebP.
- Maximum file size: 2 MB.

The profile-photo bucket is created on the first upload by the backend. If the first upload fails, check the backend Supabase configuration and Storage permissions.

## Storage and privacy

Tutor verification documents and profile photos are stored separately:

| Storage | Bucket | Access |
|---|---|---|
| Tutor qualification and identity documents | `tutor-qualification-documents` (or configured `SUPABASE_TUTOR_DOCUMENTS_BUCKET`) | Private |
| Profile photos | `tutorrush-profile-avatars` | Public-read |

Profile photos are public-read so they can be shown in account headers and tutor listings. Users should upload only an image they are comfortable making publicly visible.

Tutor qualification documents and government ID must remain in the private document bucket. Do not make the tutor document bucket public.

The backend uses the Supabase service-role key for server-side storage operations. Keep it in the backend environment only; never add it to frontend variables, source files, commits, or this README.

## Local development

### Requirements
- Node.js **20.19 or later**.
- npm.
- A MongoDB connection that supports transactions (replica-set deployment required for transaction-dependent appointment/session/payment workflows).
- Supabase project with Storage permissions.
- Google OAuth credentials if testing Google Sign-In.
- Resend and Razorpay credentials only for the corresponding email/payment features.

### Start the backend

```bash
cd backend
npm install
```

Create a backend environment file based on the required configuration described in [backend/API.md](backend/API.md). Then prepare the initial catalogue and private document storage:

```bash
npm run seed:catalogue
npm run setup:storage
npm run dev
```

The backend normally listens on the port configured by its environment. The health endpoint is:

```text
GET /health
```

It reports whether the MongoDB connection is ready.

### Start the frontend

In another terminal:

```bash
cd frontend
npm install
npm run dev
```

Configure `VITE_API_URL` to point to the backend API base URL, including `/api`. For local Vite development, the default frontend origin is usually `http://localhost:5173`.

## Environment configuration

Set environment variables in your local environment files or hosting provider's environment settings. Do not commit actual credentials.

### Frontend
- `VITE_API_URL` — backend API base URL, including `/api`.
- `VITE_GOOGLE_CLIENT_ID` — Google OAuth web Client ID.
- `VITE_MAP_TILE_URL` — optional map tile URL for a tile provider you are authorized to use.

### Backend
Configure the variables documented in [backend/API.md](backend/API.md), including the applicable:
- MongoDB connection string.
- JWT/access-token secret and refresh-token configuration.
- `CORS_ORIGINS` — comma-separated allowed frontend origins.
- `APP_PUBLIC_URL` — public frontend URL used by backend flows.
- Google OAuth Client ID for backend token verification.
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- `SUPABASE_TUTOR_DOCUMENTS_BUCKET` — optional override for the private tutor-document bucket.
- Resend API key and verified sender address.
- Razorpay keys and webhook secret if enabling payment processing.
- `PAYOUT_DETAILS_ENCRYPTION_KEY` when the payout-details encryption feature is used.
- `OSRM_BASE_URL` if configuring an OSRM routing service.

For exact setup instructions, security requirements, payment webhook configuration, location behavior, and data lifecycle details, read [backend/API.md](backend/API.md).

## Deployment

TutorRush is deployed on Render.

- Frontend: static Vite build.
- Backend: Node.js/Express web service.
- MongoDB: Atlas.
- Supabase: document and avatar storage.
- Custom domains:
  - `https://tutorrush.me`
  - `https://www.tutorrush.me` (redirects to the root domain)
  - `https://api.tutorrush.me`

Typical Render frontend settings:
- Build command: `cd frontend && npm install && npm run build`
- Publish directory: `frontend/dist`
- `VITE_API_URL=https://api.tutorrush.me/api`
- `VITE_GOOGLE_CLIENT_ID` set to the Google OAuth web Client ID.

Typical backend settings:
- Root directory: `backend`
- Build command: `npm install`
- Start command: `npm start`
- `APP_PUBLIC_URL=https://tutorrush.me`
- `CORS_ORIGINS=https://tutorrush.me,https://www.tutorrush.me`

### Client-side route refresh
TutorRush uses React Router. The frontend hosting service must serve the SPA entry point (`index.html`) for valid frontend routes such as `/student/profile` or `/tutor/application`. Configure a Render static-site rewrite from `/*` to `/index.html` with status `200` (and ensure it does not override API routing). Without this rewrite, opening or refreshing a nested route directly can return `Not Found` even though in-app navigation works.

After a merge to `main`, confirm the frontend and backend Render deploys finish successfully. A successful build/deploy does not replace end-to-end testing of authentication, document upload, photo upload, account deletion, or payments.

## Useful commands

### Frontend
```bash
npm run dev
npm run build
npm run lint
npm run preview
```

### Backend
```bash
npm run dev
npm start
npm run seed:catalogue
npm run setup:storage
```

## Documentation

- [Backend API and deployment/setup notes](backend/API.md)
- [Frontend Vite notes](frontend/README.md)

---

## Recent account and profile updates

These changes are merged into the `main` branch:

- Google Sign-In alongside existing email/password authentication.
- Google confirmation for Google-only account deletion.
- Guided tutor application with required qualification and government ID documents and no pricing field in the application.
- Clickable student/tutor profile avatar in the top-right header.
- Optional profile photo upload, Google photo default, custom photo removal, and initials fallback.
- Separate public-read avatar storage and private tutor-document storage.

Relevant merged pull requests:
- [PR #2 — Google confirmation for account deletion](https://github.com/Anurag65yu/TUTORRUSH_ME/pull/2)
- [PR #3 — Tutor application without pricing](https://github.com/Anurag65yu/TUTORRUSH_ME/pull/3)
- [PR #4 — Guided tutor application form](https://github.com/Anurag65yu/TUTORRUSH_ME/pull/4)
- [PR #5 — Clickable profile avatar and optional profile photos](https://github.com/Anurag65yu/TUTORRUSH_ME/pull/5)
