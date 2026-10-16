# TutorRush API

Base path: `/api`. JSON request and response bodies use camelCase. Protected routes
require `Authorization: Bearer <accessToken>`. Access tokens expire after 15 minutes
by default; refresh tokens are opaque, rotated on use, and stored only as hashes.

## Start

1. Copy `.env.example` to `.env` and configure MongoDB, a 32-byte-or-longer JWT
   access secret, SMTP, the public frontend URL, and Razorpay test/live credentials.
2. Ensure the MongoDB deployment supports transactions (a replica set is required
   for payment confirmation).
3. From `backend/`, run `npm install`, then `npm run dev` (or `npm start`).
   The backend uses native Node.js ES modules and requires Node.js 20.19 or later.
4. Set the Razorpay webhook URL to `/api/payments/webhook` and use the same webhook
   secret as `RAZORPAY_WEBHOOK_SECRET`.

Never expose `.env`, JWT secrets, SMTP credentials, or Razorpay secrets to the client.
Only the Razorpay key ID is returned to initialize the provider checkout UI.
For a new tutor record, provide `availability.timeZone` as an IANA timezone; update
existing tutor records with their actual timezone before allowing bookings.
To grant an existing user administrator access out-of-band, set `ADMIN_EMAIL` in
`.env` and run `npm run promote-admin`; public registration cannot create admins.

## Endpoints

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Process and database readiness |
| POST | `/auth/register` | Public | Register with `name`, `email`, `password`, initial `role` (`STUDENT` or `TUTOR`); sends verification email |
| POST | `/auth/verify-email` | Public | Consume one-time email token |
| POST | `/auth/login` | Public | Authenticate; returns user and access/refresh tokens |
| POST | `/auth/refresh` | Public | Rotate refresh token |
| POST | `/auth/logout` | Public | Revoke the supplied refresh token |
| POST | `/auth/forgot-password` | Public | Send password reset link |
| POST | `/auth/reset-password` | Public | Consume reset token and revoke active sessions |
| GET/PATCH | `/auth/me` | User | Read or update name/phone |
| POST | `/auth/change-password` | User | Change password; revokes active sessions |
| GET/PUT | `/students/profile` | Verified user | Read/create/update the caller's student profile |
| GET/PUT | `/tutors/profile` | Verified user | Read/create/update tutor profile |
| GET | `/tutors` | Public | Search approved, active tutors; filters include `subjectId`, `topicId`, `teachingMode`, `city`, `maxRatePaise` |
| GET | `/tutors/nearby?latitude=&longitude=&maxDistanceMeters=` | Public | Nearby approved tutors |
| GET | `/tutors/:id` | Public | Approved tutor profile |
| GET | `/catalogue/subjects` | Public | Active subject catalogue |
| GET | `/catalogue/subjects/:subjectId/topics` | Public | Active topics for a subject |
| POST/PATCH | `/catalogue/subjects[/:id]` | Admin | Create/update subject |
| POST | `/catalogue/subjects/:subjectId/topics` | Admin | Create topic |
| PATCH | `/catalogue/topics/:id` | Admin | Update topic |
| POST | `/requirements` | Verified student | Create a learning requirement |
| GET | `/requirements` | User | List caller's requirements |
| GET/PATCH | `/requirements/:id` | Owner | Read/update an active requirement |
| POST | `/requirements/:id/close` | Owner | Close an active/matched requirement |
| GET | `/requirements/:id/matches` | Owner | Match approved tutors by subject, topic, mode, budget, city, and recurring availability |
| POST | `/bookings` | Verified student | Request a tutor booking; server derives duration and price |
| GET | `/bookings[/:id]` | Participant | Read participant bookings |
| POST | `/bookings/:id/accept` | Assigned tutor | Accept a pending request |
| POST | `/bookings/:id/reject` | Assigned tutor | Reject a pending request |
| POST | `/bookings/:id/cancel` | Participant | Cancel before the session starts; captured payments move to `REFUND_PENDING` |
| POST | `/payments/orders` | Verified student | Create a Razorpay order for an accepted booking; requires `idempotencyKey` in the JSON body |
| POST | `/payments/:id/verify` | Payer | Verify signature and provider-captured payment |
| GET | `/payments[/:id]` | Payer | Read own payment history/details |
| POST | `/payments/webhook` | Razorpay | Verify signed provider webhook events |
| GET | `/sessions[/:id]` | Participant | List/read sessions; online meeting reference is withheld outside join window |
| PATCH | `/sessions/:id/meeting` | Assigned tutor | Set online meeting provider/reference and optional join window |
| POST | `/sessions/:id/start` | Participant | Start a confirmed, paid session during its join window |
| POST | `/sessions/:id/complete` | Participant | Complete an in-progress session |
| GET | `/tutors/:tutorId/reviews` | Public | List tutor reviews |
| POST | `/reviews` | Completed-booking student | Create one review per booking and refresh rating aggregate |
| GET | `/notifications` | User | List own notifications; `isRead`, `page`, and `limit` filters |
| PATCH | `/notifications/:id/read` | Owner | Mark one notification read |
| POST | `/notifications/read-all` | User | Mark all own notifications read |
| GET | `/admin/tutors/pending` | Admin | List pending tutor approvals |
| PATCH | `/admin/tutors/:id/verification` | Admin | Approve/reject a tutor |
| PATCH | `/admin/tutors/:id/profile-status` | Admin | Change tutor visibility status |
| PATCH | `/admin/users/:id/account-status` | Admin | Activate/suspend/deactivate an account |
| GET | `/admin/payments/refunds/pending` | Admin | Review payments awaiting manual refund processing |
| POST | `/admin/payments/:id/refund` | Admin | Submit a refund with explicit integer `amountPaise` |

## Important request rules

- Passwords are at least 12 characters and at most 72 UTF-8 bytes. Password hashes
  use bcrypt. Email verification and reset tokens are one-time, expiring, and stored
  as hashes; SMTP must be configured for those flows.
- A user may hold both student and tutor profiles. New registrations have one initial
  `role`; creating the other profile adds the corresponding entry to `roles`. Admin
  access must be granted out-of-band, never through public registration.
- Tutor availability requires an IANA `availability.timeZone`. Weekly slots use
  `dayOfWeek` 0 (Sunday) through 6 (Saturday) and `HH:mm` in that tutor timezone.
- All API date-time inputs must include `Z` or an explicit UTC offset. Money values are
  integer paise; booking amounts are calculated from the tutor's current rate and
  rounded to the nearest paise.
- A requirement can produce multiple bookings; it changes to `MATCHED` after the
  first request and remains matchable until closed/cancelled. The booking state flow
  is `PENDING → ACCEPTED → CONFIRMED → IN_PROGRESS → COMPLETED`.
  Confirmation follows verified payment. Rejection and participant cancellation are
  terminal. A cancellation after capture marks the payment `REFUND_PENDING`; an admin
  must explicitly choose a refund amount and submit it. Each payment tracks one provider
  refund, and Razorpay's webhook records its completion. Concurrent refund submissions
  are locked to avoid duplicate provider refunds; an interrupted submission may require
  operational review before it can be retried.
- Booking overlap checks and payment confirmation use MongoDB transactions. Use a
  replica-set MongoDB deployment for write operations.
- Tutor search ranks by rating, review count, and rate after eligibility filters.
  Exact matching weights, payment fees/taxes, rescheduling, qualification-verification
  provider integration, and custom-topic moderation remain product decisions and are
  not fabricated by this API.
- Meeting-provider metadata can be stored by the tutor, but this server does not
  provision voice/video rooms; integrate a provider separately.

Success responses are JSON. Errors use `{ "error": "..." }`; validation errors may
also include a `details` array. The API returns `409` for conflicts/duplicate records,
`401` for invalid authentication, `403` for authorization failures, and `400` for
invalid input.
