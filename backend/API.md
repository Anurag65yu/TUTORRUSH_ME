# TutorRush API

Base path: `/api`. JSON request and response bodies use camelCase. Protected routes
require `Authorization: Bearer <accessToken>`. Access tokens expire after 15 minutes
by default; refresh tokens are opaque, rotated on use, and stored only as hashes.

## Start

1. Copy `.env.example` to `.env` and configure MongoDB, a 32-byte-or-longer JWT
   access secret, Resend (`RESEND_API_KEY` and `EMAIL_FROM`), the public frontend
   URL, and Razorpay credentials only if enabling real-money payments. The sender
   domain used by `EMAIL_FROM` must be verified with Resend. Use
   `TutorRush <verify@send.tutorrush.me>` only after adding `send.tutorrush.me` to
   Resend and verifying its DNS records. Configure `PAYOUT_DETAILS_ENCRYPTION_KEY`
   as 64 hexadecimal characters generated from 32 cryptographically random bytes.
   This key encrypts UPI/bank details in withdrawal requests. Keep it private and
   backed up; losing or changing it makes existing requests' payout details unreadable.
   Generate one with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`
   and store it only in the backend environment.
2. Ensure the MongoDB deployment supports transactions (a replica set is required
   for acceptance, session, and payment lifecycle writes). Optionally set
   `APPOINTMENT_COMPLETION_POLICY=SESSION_END` to complete appointments at tutor session end;
   by default, appointments complete only after successful payment (`PAYMENT_REQUIRED`).
3. From `backend/`, run `npm install`, then `npm run seed:catalogue` to add the
   initial subjects, then `npm run setup:storage` to create the private Supabase
   tutor-document bucket, then `npm run dev` (or `npm start`).
   The backend uses native Node.js ES modules and requires Node.js 20.19 or later.
4. Set the Razorpay webhook URL to `/api/payments/webhook` and use the same webhook
   secret as `RAZORPAY_WEBHOOK_SECRET`.
5. For driving-time recommendations, configure `OSRM_BASE_URL` on the backend to
   an OSRM routing service you operate or are authorized to use (for example,
   `http://localhost:5001`). The service receives the student's request coordinates
   and tutor base coordinates to calculate driving-time estimates; these are not
   live-traffic estimates. If unset or unavailable, tutor recommendations still
   work and show approximate straight-line distances when GPS coordinates exist.
6. The browser Geolocation API needs no account or API key, but requires user
   permission and HTTPS in production. Online tutoring does not require GPS.
   In-person requirements require a recent browser GPS fix; if permission is denied
   or GPS is unavailable, retry from browser site settings or choose online.
   Map tiles default to OpenStreetMap with attribution;
   for production or higher traffic, configure the frontend's public
   `VITE_MAP_TILE_URL` to a tile service you are permitted to use. Do not use
   public OpenStreetMap tiles as an unlimited production tile host.
7. Appointment live-location data is deleted when sharing is withdrawn before arrival,
   a appointment is cancelled, or its session is completed. If consent is withdrawn
   after arrival, consent and exact coordinates are cleared while the arrival marker
   remains so the offline session can start. Otherwise MongoDB's TTL index
   removes them 24 hours after the scheduled end. Both participants must consent;
   only the assigned tutor can start travel and send exact location, starting no
   earlier than three hours before the session. Sharing stops when the tutor marks
   arrival, the travel window closes, consent is withdrawn, or the appointment ends.
   Positions are never returned after cancellation or completion.
8. The authenticated `GET /locations/reverse-geocode` and `GET /locations/search`
   endpoints convert selected coordinates or an explicit address search into
   readable locations. They default to OpenStreetMap Nominatim, serialize uncached
   requests to at most one per second, and cache results for 24 hours. The search
   is user-triggered, not autocomplete. The default Nominatim provider is never
   polled during continuous GPS updates; periodic reverse geocoding is allowed
   only when a custom `GEOCODING_BASE_URL` is explicitly configured, and is still
   movement- and time-throttled. For production traffic, use a geocoding service
   you are authorized to use.

Never expose `.env`, JWT secrets, Resend credentials, or Razorpay secrets to the client.
`APP_PUBLIC_URL` must be the frontend origin: use `http://localhost:5173` for local
testing and `https://tutorrush.me` in the deployed backend environment after the
domain is connected to the frontend. Verification and password-reset links use this
setting; they must not point to a local URL in production.
Set `ADMIN_EMAIL` to the intended support recipient for contact form messages. The
same setting is also used when promoting an existing account to administrator.
Only the Razorpay key ID is returned to initialize the provider checkout UI.
To grant an existing user administrator access out-of-band, set `ADMIN_EMAIL` in
`.env` and run `npm run promote-admin`; public registration cannot create admins.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Process and database readiness |
| POST | `/contact` | Public | Send a support message to the configured administrator |
| POST | `/auth/register` | Public | Register with `name`, `email`, `password`, initial `role` (`STUDENT` or `TUTOR`); sends branded verification email |
| POST | `/auth/verify-email` | Public | Consume one-time email token |
| POST | `/auth/resend-verification` | Public | Resend a verification email without disclosing whether an account exists |
| POST | `/auth/login` | Public | Authenticate; returns user and access/refresh tokens |
| POST | `/auth/refresh` | Public | Rotate refresh token |
| POST | `/auth/logout` | Public | Revoke the supplied refresh token |
| POST | `/auth/forgot-password` | Public | Send a branded, one-time password reset link |
| POST | `/auth/reset-password` | Public | Consume reset token, notify the account email, and revoke active sessions |
| GET/PATCH | `/auth/me` | User | Read or update name/phone |
| POST | `/auth/change-password` | User | Change password, notify the account email, and revoke active sessions |
| DELETE | `/auth/account` | User | Delete account after current-password confirmation; blocks unresolved appointments/refunds and anonymizes retained history |
| GET/PUT | `/students/profile` | Verified user | Read/create/update the caller's student profile |
| GET/PUT | `/tutors/profile` | Verified user | Read/create/update tutor profile details; after approval, only the bio can be updated |
| POST/DELETE | `/tutors/profile/identity-document` | Verified tutor | Upload/remove one private government ID document (PDF/JPG/PNG, max 5 MB) while the application is a draft |
| POST/DELETE | `/tutors/profile/qualifications` and `/tutors/profile/qualifications/:qualificationId` | Verified tutor | Add/remove qualifications while the application is a draft; each new qualification includes the subject it supports |
| PATCH | `/tutors/profile/qualifications/:qualificationId` | Verified tutor | Link an existing draft qualification to a selected teaching subject |
| POST/DELETE | `/tutors/profile/qualifications/:qualificationId/document` | Verified user | Upload/remove a private PDF/JPG/PNG qualification document (max 5 MB) |
| POST | `/tutors/profile/application` | Verified tutor | Submit selected subjects, teaching topics, ID proof, qualifications, and documents for admin review; may include a fresh GPS fix to save as the private tutor service-area point for approximate nearby distances |
| PATCH | `/tutors/profile/accepting-requests` | Approved tutor | Go online/offline to control whether new student requests are sent to the tutor |
| PATCH | `/admin/tutors/:id/removal` | Admin | Remove an active approved tutor from recommendations and disable requests, with a required reason shown to the tutor |
| GET | `/tutors` | Public | Search approved tutors currently accepting requests; filters include `subjectId`, `topicId`, `teachingMode`, `city`, `maxRatePaise` |
| GET | `/tutors/nearby?latitude=&longitude=&maxDistanceMeters=` | Public | Approved, available tutors sorted by approximate distance to the requested point |
| GET | `/tutors/:id` | Public | Approved tutor profile |
| GET | `/catalogue/subjects` | Public | Active subject catalogue |
| GET | `/catalogue/subjects/:subjectId/topics` | Public | Active topics for a subject |
| POST/PATCH | `/catalogue/subjects[/:id]` | Admin | Create/update subject |
| POST | `/catalogue/subjects/:subjectId/topics` | Admin | Create topic |
| PATCH | `/catalogue/topics/:id` | Admin | Update topic |
| POST | `/requirements` | Verified student | Create a learning requirement; `OFFLINE`/`EITHER` require `location`, `locationCapturedAt`, and `locationAccuracyMeters` from a recent browser GPS fix |
| GET | `/requirements` | User | List caller's requirements |
| GET | `/requirements/open` | Online approved tutor | List active requests matching approved subjects, mode, location, and rate |
| POST | `/requirements/:id/accept` | Approved accepting tutor | Atomically claim an open request and create its appointment/session; offline acceptance also requires a current `locationFix` |
| GET/PATCH | `/requirements/:id` | Owner | Read/update an active requirement |
| POST | `/requirements/:id/close` | Owner | Close an active/matched requirement |
| GET | `/requirements/:id/matches` | Owner | Match approved tutors by subject, topic, mode, budget, and nearby location; includes driving ETA only when OSRM is configured |
| GET | `/locations/reverse-geocode?latitude=&longitude=` | User | Convert a selected/current point to an address (cached and rate-limited) |
| GET | `/locations/search?query=` | User | Search up to five locations when explicitly requested (cached and rate-limited) |
| GET | `/live-locations/:appointmentId` | Appointment participant | Read location-sharing consent and tutor travel status for an accepted in-person appointment |
| POST | `/live-locations/:appointmentId/consent` | Verified appointment participant | Opt in or withdraw; both people must opt in before tutor location can be shared |
| POST | `/live-locations/:appointmentId/travel/start` | Verified assigned tutor | Start travel and location sharing after mutual consent, within three hours of the session |
| POST | `/live-locations/:appointmentId/travel/arrive` | Verified assigned tutor | Mark arrival and immediately stop location sharing |
| POST | `/live-locations/:appointmentId/position` | Verified assigned tutor | Send a validated position while travel sharing is active |
| POST | `/appointments` | Verified student | Request a tutor appointment; only one active appointment per student and committed tutor is allowed; server derives duration and price; offline requests require a recent location fix |
| GET | `/appointments[/:id]` | Participant | Read participant appointments |
| POST | `/appointments/:id/accept` | Assigned tutor | Idempotently accept a pending request, create its scheduled session, and notify both participants; offline acceptance requires a current `locationFix` |
| POST | `/appointments/:id/reject` | Assigned tutor | Reject a pending request |
| POST | `/appointments/:id/cancel` | Student or assigned tutor | Cancel a pending or accepted appointment only before its session starts; captured payments move to `REFUND_PENDING` |
| POST | `/payments/orders` | Verified student | Create a Razorpay order for the server-calculated final amount after a session ends; requires `idempotencyKey` |
| POST | `/payments/demo` | Verified student | Record an idempotent simulated `SUCCESS` or `FAILURE`; never charges real money |
| POST | `/payments/:id/verify` | Payer | Verify signature and provider-captured payment |
| GET | `/payments[/:id]` | Payer | Read own payment history/details |
| POST | `/payments/webhook` | Razorpay | Verify signed provider webhook events |
| GET | `/tutors/earnings` | Tutor | Read successful real Razorpay earnings, available balance, transaction history, and withdrawal history |
| POST | `/tutors/withdrawals` | Verified approved tutor | Request a positive `amountPaise` using `payoutMethod` (`UPI` or `BANK`) and `payoutDetails`; open requests reserve available funds |
| GET | `/sessions[/:id]` | Participant | List/read sessions; meeting URL is always available to the assigned tutor and withheld from students outside the join window |
| PATCH | `/sessions/:id/meeting` | Assigned tutor | Save an authorized HTTPS meeting URL (localhost HTTP for development); TutorRush does not provision or host meetings |
| POST | `/sessions/:id/start` | Assigned student or tutor | Start an accepted session during its join window (online sessions require a meeting link; offline sessions require recorded tutor arrival) |
| POST | `/sessions/:id/join` | Assigned student or tutor | Record that the participant opened the external online meeting link |
| POST | `/sessions/:id/request-end` | Student participant | Request to end an in-progress session; billing continues until tutor confirmation |
| PATCH | `/sessions/:id/request-end` | Assigned tutor | Confirm or decline a student's end request; confirmation ends and bills the session |
| POST | `/sessions/:id/complete` | Assigned student or tutor | End an in-progress session; server timestamps and calculates the final paise amount |
| GET | `/tutors/:tutorId/reviews` | Public | List tutor reviews |
| GET | `/reviews/appointment/:appointmentId` | Paying student | Read their review for a paid appointment |
| GET | `/reviews/mine` | Student | List the caller's submitted reviews |
| POST | `/reviews` | Student with a paid completed appointment | Create one rating per appointment and refresh rating aggregate |
| GET | `/notifications` | User | List own notifications; `isRead`, `page`, and `limit` filters |
| PATCH | `/notifications/:id/read` | Owner | Mark one notification read |
| POST | `/notifications/read-all` | User | Mark all own notifications read |
| GET | `/admin/tutors` and `/admin/tutors/pending` | Admin | List tutor profiles or applications awaiting review/decision |
| GET | `/admin/tutors/:id` | Admin | Read a tutor's full profile, application, qualification metadata, rating, and paginated reviews |
| GET | `/admin/tutors/:tutorId/identity-document` | Admin | Create a short-lived signed URL for the private identity document |
| GET | `/admin/tutors/:tutorId/qualifications/:qualificationId/document` | Admin | Create a short-lived signed URL for a private qualification document |
| PATCH | `/admin/tutors/:id/interview` | Admin | Schedule/reschedule a future online interview; notifies the tutor |
| PATCH | `/admin/tutors/:id/interview/complete` | Admin | Mark an interview complete after its scheduled time |
| PATCH | `/admin/tutors/:id/verification` | Admin | Approve or reject an application after its interview is marked complete |
| PATCH | `/admin/tutors/:id/profile-status` | Admin | Change tutor visibility status |
| PATCH | `/admin/users/:id/account-status` | Admin | Activate/suspend/deactivate an account |
| GET | `/admin/overview` | Admin | Read platform counts and recent appointments |
| GET | `/admin/sessions` | Admin | Search and filter sessions by participant/topic, status, date, and pagination; returns live/upcoming/completed/cancelled counts |
| GET | `/admin/sessions/:id` | Admin | Read session details and its append-only participant activity timeline |
| GET | `/admin/payments/refunds/pending` | Admin | Review payments awaiting manual refund processing |
| POST | `/admin/payments/:id/refund` | Admin | Submit a refund with explicit integer `amountPaise` |
| GET | `/admin/withdrawals[?status=...]` | Admin | Review tutor withdrawal requests and access decrypted payout details for manual processing |
| POST | `/admin/withdrawals/:id/review` | Admin | Approve/reject a request or mark an approved external transfer paid with its UPI transaction ID/bank UTR |

## Important request rules

- Passwords are at least 12 characters and at most 72 UTF-8 bytes. Password hashes
  use bcrypt. Email verification and reset tokens are one-time, expiring, and stored
  as hashes; Resend must be configured for those flows.
- A user may hold both student and tutor profiles. New registrations have one initial
  `role`; creating the other profile adds the corresponding entry to `roles`. Admin
  access must be granted out-of-band, never through public registration.
- Tutors set no weekly availability before verification. After approval, they can
  go online/offline to receive matching requests. A tutor can hold only one active
  commitment: an accepted/confirmed appointment through its scheduled end, any
  in-progress or session-completed appointment, or a completed appointment with failed or
  pending payment. Appointment cancellation releases the commitment; an accepted session
  whose scheduled end has passed no longer blocks availability. The server uses a
  transactional tutor-row lock for acceptance and availability changes, and rejects
  attempts to go online while committed. Tutor search, recommendations, and open
  request feeds exclude committed tutors. A previously online tutor becomes eligible
  again after the commitment clears; a tutor who turned availability off remains off.
- Tutor documents use Supabase Storage. Configure `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY`, and optionally `SUPABASE_TUTOR_DOCUMENTS_BUCKET`;
  never expose the service-role key to the frontend. The setup command creates
  a private bucket limited to PDF, JPG, and PNG files up to 5 MB.
- Tutor onboarding presents professional profile details and the teaching application
  in one page. Before applying, a tutor must verify email and provide a full name,
  valid mobile number, city, professional introduction, experience, rate, and
  teaching mode. They must select at least one active subject and teaching topic,
  upload one government-issued identity document, and each qualification needs a title,
  institution, passing year, and uploaded document before submission. Documents are
  manually reviewed by an admin; file type and signature checks do not independently
  verify that a credential is genuine. Application states are `DRAFT`,
  `SUBMITTED`, `INTERVIEW_SCHEDULED`, `INTERVIEW_COMPLETED`, `APPROVED`, and
  `REJECTED`. Application details are locked after submission. Admins schedule an
  interview and provide its time and HTTPS meeting link; the tutor can view both.
  Admins must mark the interview complete before approving or rejecting the tutor.
  Rejection is final and cannot be resubmitted. Approved tutors can update their
  professional profile, including the bio shown to students in tutor recommendations.
- Tutor and student dashboards show live-location sharing panels at the top for
  active in-person appointments. Sharing remains opt-in for both participants.
- Account deletion requires the current password and is blocked while appointments,
  payments, or refunds are unresolved. Completed history is retained with personal
  details removed, and tutor identity and qualification documents are removed from private storage.
- All API date-time inputs must include `Z` or an explicit UTC offset. Money values are
  integer paise; the appointment snapshots the agreed hourly rate. Final session price is
  `hourlyRatePaise × actual elapsed milliseconds / 3,600,000`, rounded to the nearest
  paise with half-paise values rounded up (and a one-paise minimum).
- A student requirement includes one requested session time and duration. It is
  broadcast to currently online, approved tutors matching subject/topic, mode,
  location, and budget. The first eligible tutor to accept atomically matches the
  requirement and creates one appointment plus its scheduled session; competing accepts
  fail. Either acceptance endpoint makes the tutor's next action session setup/start;
  the student can review the schedule and join when permitted. Only the assigned
  tutor can start/end; start/end timestamps and final amount come from the backend,
  not client timer values. Session end records `SESSION_COMPLETED`, then payment is due from the
  student. On verified payment, `PAYMENT_REQUIRED` policy marks the appointment
  `COMPLETED`; setting `APPOINTMENT_COMPLETION_POLICY=SESSION_END` completes the appointment
  at session end instead. The default is `PAYMENT_REQUIRED`. Rejection and participant
  cancellation are terminal. A cancellation after capture marks the payment `REFUND_PENDING`; an admin
  must explicitly choose a refund amount and submit it. Each payment tracks one provider
  refund, and Razorpay's webhook records its completion. Concurrent refund submissions
  are locked to avoid duplicate provider refunds; an interrupted submission may require
  operational review before it can be retried.
- Offline requirement creation and direct offline appointment requests require a valid
  GeoJSON point, a capture timestamp no more than five minutes old, and GPS accuracy
  of 1,000 metres or better. An offline tutor acceptance likewise submits a fresh
  `locationFix` and must be within 50 km of the saved student destination. These
  timestamp and accuracy checks validate the submitted browser fix; the browser
  permission prompt is never bypassed. The accepted appointment stores its destination
  point for the appointment-specific map. The new timestamp/coordinate properties are
  optional schema fields, so existing records remain readable; older city-only
  offline requests cannot be newly accepted and must be recreated with GPS or
  changed to online.
- Offline live location is returned only to the two appointment participants and only
  during the authorized mutual-consent travel phase. The student map polls for
  updates; it shows the tutor's server-received timestamp and marks the last fix
  stale after 30 seconds. It also labels the saved student destination. Tutor GPS
  watching stops when sharing ends, and server-side updates are rejected after
  arrival, cancellation, completion, consent withdrawal, or closure of the travel
  window. Online appointments never call the live-location APIs.
- The session panel displays the agreed appointment duration and warns within five
  minutes of that duration. The timer does not automatically end a session; only the
  assigned tutor can end it, and server timestamps determine billed duration.
- Appointment overlap checks and payment confirmation use MongoDB transactions. Use a
  replica-set MongoDB deployment for write operations.
- Tutor search ranks by rating, review count, and rate after eligibility filters.
  Exact matching weights, payment fees/taxes, rescheduling, qualification-verification
  provider integration, and custom-topic moderation remain product decisions and are
  not fabricated by this API.
- Online meeting links are tutor-provided external HTTPS URLs (localhost HTTP is
  allowed for development) and are disclosed to students during the 15-minute join
  window and while the session is in progress; the student panel shows the link
  after the tutor starts. TutorRush does not provision or host the meeting.
- The dashboard uses the explicitly labelled DEMO payment endpoint by default, which
  simulates success/failure without a charge. `/payments/orders` and signature
  verification remain the real Razorpay integration. Tutor earnings include only
  successful Razorpay payments (not DEMO payments) and currently represent the full
  captured amount because no platform commission is configured. Withdrawal requests
  reserve available earnings and are reviewed manually by an admin; TutorRush does
  not initiate UPI or bank transfers. Admins mark a request paid only after sending
  the external transfer and recording its transaction reference. UPI/bank details
  are encrypted per request and decrypted only for admin withdrawal review.

Success responses are JSON. Errors use `{ "error": "..." }`; validation errors may
also include a `details` array. The API returns `409` for conflicts/duplicate records,
`401` for invalid authentication, `403` for authorization failures, and `400` for
invalid input.
