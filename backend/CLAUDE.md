# Wassel backend — package structure

The backend is organized **by feature, not by layer**. Every feature is its own module
under `com.wassel.backend`, with `controller/`, `service/`, `repository/`, `entity/`,
`dto/`, `exception/`, `config/` subpackages created **only when the module has a class
that needs one**. Don't create empty placeholder folders, and never add a top-level
layer package like `com.wassel.backend.controller` or `com.wassel.backend.service` —
that's the structure this codebase moved away from.

## Current modules

- `auth` — login and sessions (SCRUM-168): `POST /api/auth/login`, `POST /api/auth/logout`,
  `GET /api/auth/me`. The JWT (HS256) lives only in an HttpOnly, `SameSite=Strict` cookie
  (`wassel_token`), never in a response body. `config/JwtAuthenticationFilter` reads it and
  reloads the `User` on every request (so disabling an account or changing a role is immediate)
  and sets the `User` entity as the principal, which is what controllers' `@AuthenticationPrincipal
  User` expects. Login failures are one generic 401 (unknown email, wrong password, disabled
  account, locked account). No refresh tokens. The app refuses to start if `JWT_SECRET` is under 32 bytes.
  Lockout (SCRUM-171): `wassel.auth.lockout.max-failures` wrong passwords in a row (`LOCKOUT_MAX_FAILURES`,
  default 5) lock the account for `wassel.auth.lockout.duration` (`LOCKOUT_DURATION`, default 15m;
  `config/LockoutProperties`), kept on `User` as `failedSignIns` and `lockedUntil` (migration V9). The lock ends
  by itself and starts the count over; the right password clears the count; each lock is logged at WARN with the
  user id and end time. `AuthService.login` counts the attempt *before* checking the password, with one
  conditional update (`UserRepository.countSignInAttempt`: not locked and under the limit), and a refused attempt
  is answered like an unknown email (the dummy hash is still checked, so the timing matches) without trying the
  password. So guesses sent at the same moment get no more than the limit between them, and no row lock is held
  during the BCrypt check. Lockout counts passwords only: wrong 2FA codes keep their own limit (below), and an
  invited account (no password) or an unknown email has nothing to count.
  The cost every lockout has: anyone who knows an email can keep that account locked by sending
  wrong passwords every 15 minutes. There is no endpoint for an admin to lift a lock early.
  Two-factor (SCRUM-172): login is two steps and 2FA has no off switch. `POST /api/auth/login` checks
  the password, emails a 6-digit code through `Mailer` and answers 204 with a pending cookie
  (`wassel_2fa`, HttpOnly, `SameSite=Strict`, 15 min) and no session. `POST /api/auth/2fa/verify
  {code}` exchanges the code for the `wassel_token` session and the user body, and
  `POST /api/auth/2fa/resend` sends a fresh code. The pending token is a random opaque value, not a
  JWT, and `JwtAuthenticationFilter` only reads `wassel_token`, so it can never act as a session.
  `entity/LoginCode` (table `login_codes`, one row per user, unique `user_id`) stores only SHA-256
  hashes of the code and the token. A code lasts 5 minutes and a pending login 15. Five wrong codes
  end the pending login (the user signs in again). A new login or resend is allowed once per 60
  seconds (429); a completed login doesn't count towards that. Attempts, used and resend are
  conditional updates, not read-then-write, so parallel requests can't win twice or get extra
  guesses. A new login deletes the user's row only if it may replace it (used, or older than the
  cooldown): a racing login's fresh row then survives, and the insert hits the unique `user_id`
  instead of both logins getting a code. `TwoFactorService.verify` is `noRollbackFor` its two exceptions so the attempt count
  survives them, which means `AuthService.completeLogin` must never be `@Transactional`. Statuses:
  wrong or expired code 400, pending login gone 401, too soon 429. Logout clears both cookies.
  `TwoFactorService` logs each wrong code at WARN with the user id and attempt number (never the
  code), because the exception handler's line names no user and repeated wrong codes are what a
  guessing attempt looks like. Locally, the code is in the log.
  Password flows (SCRUM-169): `POST /api/auth/forgot-password` (204 for every outcome, a failed send
  and the daily cap included; emails a link only
  for an existing, enabled account, at most once per 60 seconds) and `POST /api/auth/password`
  (sets the password from a token, for both first-time set and reset; a bad, expired or used
  token is one generic 400). Tokens (`entity/PasswordToken`) are 32 random bytes, stored only as
  a SHA-256 hash, single-use (a conditional update, so concurrent requests can't both win), valid
  24h for an invite and 30min for a reset, and a new token voids the user's older ones. Passwords
  are 10+ characters and at most 72 UTF-8 bytes (BCrypt's limit, `dto/MaxBytes`). After a password
  is set, auth publishes `event/PasswordSetEvent`; other modules listen (drivers does), so auth
  never imports them. `service/Mailer` sends email (links point at `FRONTEND_BASE_URL`), and which
  implementation runs is decided by profile (SCRUM-187): `SmtpMailer` everywhere except `local` and
  `test`, where `LoggingMailer` prints the email, link or login code included, to the log instead.
  The split is by `@Profile`, so a deployed environment can't print a code or link, and if the two
  ever drift there are zero or two `Mailer` beans and startup fails. `SmtpMailer` uses
  `spring-boot-starter-mail` with `MAIL_HOST`/`MAIL_PORT`/`MAIL_USERNAME`/`MAIL_PASSWORD` (Gmail and an
  app password for now; Gmail sends as the signed-in account whatever the from address says, so the
  sender is `MAIL_USERNAME`). A failed send throws and answers a generic 500, so the user retries; the cause is
  logged at ERROR. Where the send runs (SCRUM-289, `docs/contracts/auth-email.md`): sign-in, resend and
  forgot-password are not `@Transactional`. The code or token and the cap's slot are written in one short
  `TransactionTemplate` transaction (tx1), the send follows its commit on the request thread, so no database
  connection is held while the provider is called, and a failed send is undone in a second short transaction
  (tx2): login deletes its own row (`LoginCodeRepository.deleteUnsent`, conditional on id and code hash, so a racing
  login's row is never removed), resend puts the previous code back (`restore`: code, expiry, send time and attempts,
  plus the guesses made at the new code), forgot-password deletes its token (`deleteUnused`) and voids the user's older links only after the send succeeded
  (`voidUnusedExcept`). `service/SendUndo` runs
  tx2 and never throws; an undo that fails is logged at ERROR. Not `afterCommit` or an event listener: both run
  before the connection is released. Admin and head invites (`PasswordService.sendInvite`, called from `accounts` and
  `drivers`) still send inside the transaction that creates the account, so a failed send still rolls the account back
  there. The send still has `spring.mail` 5 second timeouts: they are per network step, so they bound a hang
  (now of a request thread), not the whole send.
  Daily cap (SCRUM-289): table `auth_emails` (V18, one row per send attempt: user id, kind, time; no address),
  `service/AuthEmailBudget`. `claim` runs inside tx1 under its own advisory lock (`289_001`; the notification cap
  keeps `283_001` in `inbox`: both draw on one provider quota, so a third key must be a new constant), is refused by
  the daily cap, the reset share or the per-account limit (`AUTH_EMAIL_*` in `application.yml`; the per-account limit
  counts an account's own kind only, sign-in codes and resends for a login and reset links for a reset, so a reset
  flood can never refuse a sign-in), counted from Beirut midnight, and answers login and resend with 503 +
  `Retry-After` (`AuthEmailCapException`) and forgot-password with 204. `forgotPassword` takes the lock (`lock()`)
  before it reads its cooldown, so parallel requests send one link. A failed send gives its slot back (`AuthEmailBudget.refund`, in the same
  transaction as the undo, so an outage cannot use up an account's limit), and an invite's slot is recorded in the
  invite's own transaction and rolls back with it. Invites are never refused. A failed
  send is rethrown as `AuthEmailSendException` (kind, user id and the provider's class only, never its message:
  SMTP errors carry the address). Figures, the sum rule's numbers, the tests and the measurement are in
  `docs/testing/SCRUM-289/report.md`; the numbers for the caps are in `docs/contracts/auth-email.md`. The test profile
  lifts the caps (`application-test.yml`) so the shared database's count cannot trip other suites; a cap test sets its own
  with `@TestPropertySource` (one more Spring context, so put such tests together).
  Independent testers should challenge: no connection held during any auth send; a failed send leaves no usable code or
  link and never blocks an immediate retry; the resend undo restores the old code; the cap and its two sub-limits hold
  across parallel requests and Beirut midnight; refusals reveal nothing (forgot-password is always 204); admin invites
  are never refused; logs hold ids and counts only. A missing
  `MAIL_USERNAME` stops startup, but a missing `MAIL_PASSWORD` does not (Boot binds it as the literal
  text), so `docker-compose.staging.yml` is what refuses to start without it.
  Brevo (SCRUM-197): `BrevoMailer` sends through Brevo's HTTPS API (`POST /v3/smtp/email`, key in the `api-key`
  header) for hosts that block outbound SMTP, such as Railway outside its Pro plan. `wassel.mail.provider`
  (`MAIL_PROVIDER`, default `smtp`) picks `SmtpMailer` or `BrevoMailer`; both are also limited to the
  `!local & !test` profiles, so there is still exactly one `Mailer` in every setup (`MailerProfileTests`) and a
  deployed environment never prints a code. `brevo` needs `BREVO_API_KEY` and `BREVO_SENDER_EMAIL` (an address
  verified in the Brevo account, since Brevo only sends from a verified sender); a blank one stops startup, and
  `MAIL_USERNAME`/`MAIL_PASSWORD` are then unused. Same failure rule as SMTP: a rejected or timed-out send
  (5 s) throws, so the user retries (nothing is left behind: see where the send runs, above). The exception carries only its
  type: never the key or the response body, which can echo the recipient. Local and staging keep SMTP.
  Rate limit (SCRUM-288): `config/RateLimitFilter` refuses repeated POSTs from one address to the six public endpoints
  (`login`, `2fa/verify`, `2fa/resend`, `logout`, `forgot-password`, `password`) with a 429 problem detail and `Retry-After`,
  before the body is read and before any account is looked up. It sits after `CorsFilter` in `SecurityConfig` (so the 429
  carries CORS headers; `Retry-After` is an exposed header for the direct-to-backend dev setup). `service/RateLimiter` is a
  fixed-window counter per `endpoint:address` in a `ConcurrentHashMap` (so up to twice the limit across a window edge; expired
  keys are purged once a window; past 100,000 keys new ones pass unchecked rather than lock everyone out). `config/RateLimitProperties`
  (`wassel.auth.rate-limit.*`, env `RATE_LIMIT_*`; **off unless `RATE_LIMIT_ENABLED=true`**, because with `trusted-proxy-hops` 0 everyone behind Railway shares one bucket; defaults per minute: login 30, 2FA verify 60, resend 20, logout 60,
  forgot-password 10, set-password 30). **The address:** `config/ClientAddressResolver`. `trusted-proxy-hops` 0 (default) ignores
  `X-Forwarded-For` and uses the connection's address, so a forged header can never choose the bucket; N takes the Nth entry from
  the right (each trusted proxy appends), falls back to the connection when the chain is shorter than N or the entry is not an
  IP literal (no name is ever resolved), reduces IPv6 to its /64 and maps `::ffff:a.b.c.d` to IPv4. The first refusal of a window
  is logged at WARN with the connection address and the raw header, so what the backend really sees behind Vercel and Railway can
  be read off the log (README, "Rate limit on the sign-in endpoints"; **not yet confirmed against the live hosts**, so production
  runs at 0 until it is). **In memory: resets on a restart and assumes one backend instance.** The other 429 of the flow
  (`CodeCooldownException`, a code sent under a minute ago) has no `Retry-After`; the frontend tells the two apart by that header.
  Turned off in the `test` and `e2e` profiles (every test signs in from 127.0.0.1); `RateLimitTests` turns it on. Length limits
  (same ticket): the login and forgot-password email is at most 255 characters (the column), the login password at most 72 bytes
  (BCrypt's limit, `dto/MaxBytes`: no account can have a longer one), the set-password token at most 200 (a real one is 43), and
  a driver's names 100 and email 255 (`CreateDriverRequest`), each a 400 naming the field instead of a 500 from the database.
  Known limits: a password change does not revoke existing sessions (tokens are stateless); the
  fix is a "tokens valid from" timestamp on `User` checked by `JwtAuthenticationFilter`. And
  anyone who knows an email can call forgot-password once a minute; each new link voids the
  previous one, so they can keep that person's link from working and fill their inbox. Someone who
  has a user's password can try 5 login codes a minute (about 7,200 a day against a million codes)
  and, by logging in every minute, keep that user's code from being usable. Account lockout
  (SCRUM-171) does not change this, since it counts wrong passwords and this caller has the right
  one. Limits that real email adds:
  - **Forgot-password reveals which emails have accounts, by timing only.** The status is 204 for every outcome
    (SCRUM-289), but a registered email still waits for the send (a second or so) on the request thread, and an unknown
    one or one in its cooldown answers at once. Accepted for now. The fix is to send off the request thread. Login is
    not affected: its email only goes out after a correct password.
  - **One account can stop every login.** Login and forgot-password each allow one email a minute
    per account, about 1,440 a day, against Gmail's roughly 500. Once Gmail refuses, every login
    answers 500, because 2FA has no off switch. Account lockout and a provider with a higher limit are
    the fixes; Gmail is not meant for real users.
  - The forgot-password cooldown is read-then-write. The send is no longer inside its transaction, which narrows the
    window, but parallel requests for one account can still each send an email.
  - If the provider accepts a message but the reply times out, the undo deletes or restores a code or link the user did
    receive; they ask for another, and that is allowed at once. A crash between the commit and the send leaves a code
    nobody received until it expires (5 minutes; a new login is blocked for 60 s). Older reset links stay voided after a
    failed forgot-password send.
  - Each login opens a fresh encrypted connection to Gmail on the request thread, outside any transaction, so it takes a
    second or more longer than when the email was only logged (not measured).
- `users` — the `User` entity and `Role` enum, plus `UserRepository`/`UserService` for other
  modules to look up one of their own school's users by id and role (e.g. students, validating
  a parent-link target), and for auth to find users by email and create accounts. The foundational
  module (see Dependencies below). `config/AdminSeeder` creates the first admin on startup from
  `ADMIN_EMAIL`/`ADMIN_PASSWORD` (skipped if unset or the email already exists).
  An invited account has no password yet: it stores the sentinel hash `User.NO_PASSWORD_HASH`
  (`"!"`, since `password_hash` is NOT NULL), `User.hasPassword()` tells it apart, and login treats
  it like an unknown email. `UserService.createInvitedUser` creates one. Emails are unique across
  the whole platform, not per school (a taken email is a 409 with `errors.email`).
- `schools` — school-level settings. Real module: arrival/dismissal times
  (SCRUM-178), the holiday calendar — add, list, delete (SCRUM-101/214) — and half-day marking
  (SCRUM-102) are done. A date can't be both a holiday and a half-day.
- `demo` - an opt-in seeder for the demo school (SCRUM-200). `config/DemoDataSeeder` runs on startup only
  when `DEMO_DATA_ENABLED=true` (the bean doesn't exist otherwise) and `service/DemoDataService` creates a
  head of transportation, a parent, vehicles, drivers (active, with the demo password, no invite email),
  students (with address and pin, two linked to the parent) and school times, always through the other
  modules' services. Idempotent: every step looks for what it would create first, and school times that
  are already set are kept. The guard: if any account exists beyond the demo ones and the seeded admin, it
  logs a warning and does nothing unless `DEMO_DATA_FORCE=true`. Demo emails are `DEMO_EMAIL_BASE` with a
  `+tag` (`demo+head@...`), so on a deployed environment, where sign-in emails a code, pointing the base
  at a real Gmail-style mailbox lets every demo account receive its code. Accounts are unique across the
  platform, so the seeder serves one school (the seeded admin's). Needs `DEMO_PASSWORD` (10+ characters).
  Setup is in the README ("Demo data"). Depends on `users`, `schools`, `vehicles`, `drivers`, `students`.
- `common` — cross-cutting code that belongs to no single feature:
  `config/SecurityConfig`, `exception/GlobalExceptionHandler`.
- `vehicles` — fleet vehicles: create, set capacity, deactivate/reactivate, with
  validation (SCRUM-163). Real module. Lowering a vehicle's capacity below the number of students
  already on the route it is assigned to is a 409 (SCRUM-241, equal to the count is allowed,
  `VehicleCapacityConflictException`); declares `service/VehicleOccupancyGuard` (how many students
  are on this vehicle's route now, or 0) for `routes` to implement
  (`RouteVehicleOccupancyGuard`), so `vehicles` never imports `routes` — which already imports
  `vehicles` for the reverse check, and both importing each other would be a cycle. The same
  pattern `routes.service.ActiveRunGuard`/`runs.service.RunActiveRunGuard` use.
  **Capacity locks (SCRUM-259).** Every change that can leave a route with more students than seats
  locks rows before its check, always vehicle first, then route, so two of them wait for each other
  instead of both passing on stale numbers (SCRUM-236's BUG-2), and never deadlock: `setCapacity`
  locks the vehicle, then its route (the guard, `RouteRepository.findLockedBySchoolIdAndVehicleId`);
  `RouteService.editRoute` locks the requested vehicle (`VehicleService.lockVehicles`), then the route;
  `addStudent` locks the route; generated-routes apply locks the planned vehicles in id order, then
  every route of the school, before its comparison. Removing, reordering and deleting take no lock,
  since they never add a student or remove a seat.
- `drivers` — driver roster: add/invite, resend invite, assign/unassign a vehicle, with
  validation (SCRUM-164). Real module. Depends on `vehicles` (via its service) to check a
  vehicle exists and is active before assigning a driver to it. Adding a driver also creates an
  invited DRIVER account and emails the set-password link (resend sends a fresh one, and creates
  the account for drivers added before accounts existed); the driver moves from INVITED to ACTIVE
  when they set a password. Depends on `auth` (`PasswordService`, `PasswordSetEvent`) and `users`.
- `accounts` — invited accounts (SCRUM-169): the head of transportation invites and lists their
  school's parents (`/api/head-of-transport/parents`), and the admin invites head of
  transportation accounts into the admin's school (`/api/admin/head-of-transport`). No names yet,
  the `User` only has an email. Depends on `auth` and `users`.
  Revoking access (SCRUM-98): `PATCH .../{id}/revoke` and `.../{id}/restore` set `User.enabled`, on parents
  (head of transportation), drivers (head of transportation, in `drivers`) and head of transportation accounts
  (admin, `/api/admin/head-of-transport`). Nothing new is needed to end sessions: `JwtAuthenticationFilter`
  reloads the user on every request and drops a disabled one, and login, 2FA, forgot-password and set-password
  all refuse a disabled account. `UserService.setEnabled(schoolId, actorId, userId, role, enabled)` is the one
  place: it looks the account up by school **and role** (so a head of transportation can't reach an admin, a
  head, or anyone in another school: all a 404), and refuses revoking yourself (403, `RevokeNotAllowedException`).
  Doing it twice is fine. `AccountResponse.status` is `"revoked"` while disabled. A driver's revoke also sets
  `DriverStatus.DEACTIVATED` and releases the vehicle (so another driver can take it); restore goes back to
  `ACTIVE`, or `INVITED` if no password was ever set, and does not give the vehicle back. Known limit: the
  driver's route still names them; the head of transportation reassigns it through a run (`POST /api/head-of-transport/runs/{runId}/reassignments`, SCRUM-264, in `runs`). There is no admin screen for
  revoking a head of transportation yet (API only).
- `geocoding` — turns a free-text address into coordinates via the public Nominatim instance
  (SCRUM-211). `service/Geocoder` is the interface other modules use (`students` is the only
  caller so far); `NominatimGeocoder` is the only implementation, throttled to at most one
  request per second (`synchronized` on a tracked last-request time) and caching every answer,
  including "not found", by the trimmed address text, so the same address is never requested
  twice. A failed or empty lookup returns `Optional.empty()`, never an exception — that's an
  expected outcome, not a server error — but only a real answer is cached: a lookup that fails
  (an error, or no answer in time) is retried next time, so a short outage doesn't leave an
  address "not found" until a restart. Requests time out after 5 s (`NOMINATIM_TIMEOUT`, connect
  and read) because the call runs inside `StudentService.updateAddress`'s transaction and would
  otherwise hold a database connection while Nominatim hangs. Results are restricted to Lebanon
  (`NOMINATIM_COUNTRY_CODES`, default `lb`, blank turns it off): without a country a street name
  alone resolves to its best match worldwide ("Verdun Street" is in Sydney). The address goes
  into the query as a URI variable, so characters like `{ } % & # +` and Arabic text arrive
  intact. Tests that save an address mock `Geocoder` (`@MockitoBean`) so no test makes a real
  request. `RestClient.Builder` isn't auto-configured by
  `spring-boot-starter-webmvc` alone, so `config/GeocodingConfig` provides it as a bean itself.
  Manual check against 20 real Lebanese addresses (2026-10-16): 18/20 hit, both misses were
  deliberately informal/landmark-style addresses ("near the old bakery, Furn El Chebbak") rather
  than a street or town name — matches the ticket's expectation that informal addresses are the
  case the manual-pin fallback exists for.
- `students` — student roster. Real module: add (with an optional address, SCRUM-213), list,
  search/filter by query/status/grade/route (SCRUM-167), and editing address, map-pin location,
  and parent-linking (SCRUM-166) are done. Pausing and archiving a student is the `roster` module (SCRUM-270, below); a student is `ACTIVE`, `PAUSED` or `INACTIVE` (archived). The
  frontend's CSV import screen (SCRUM-160) calls this module's own create-student endpoint
  once per row (SCRUM-193) — there is no bulk/batch endpoint, so a large file is one request
  per row, sequential and not atomic: a failure partway through leaves a partial import. The old `route` string column
  exists for filtering only and is never written; real route membership (SCRUM-209) is
  `routeId`/`stopPosition`, a student is a stop on at most one route, and `stopPosition` is a
  watermark (next = current max + 1 on that route), not a compacted sequence — removing a stop
  never renumbers another student's position, and display order always comes from sorting by it,
  never from its raw value. `StudentService.assignToRoute`/`removeFromRoute`/`countOnRoute`/
  `listOnRoute`/`isOnRoute`/`clearRoute`/`reorderRoute` are for the `routes` module to call; this
  module never imports `routes` (it takes a plain route id, the same way `route` is a plain
  string). `getRouteId` (SCRUM-238) is the same idea for one student at a time: `routes` uses it
  to find which route a student is on without this module exposing `routeId`/`stopPosition` on
  `StudentResponse` itself. `getStudent` and `findChildOf` (SCRUM-238) are for a module (e.g.
  `absences`) that needs one student's current fields, or a parent-ownership check on a
  `studentId` path variable — `findChildOf` returns empty for a wrong school, an unknown id,
  *and* a student linked to a different parent, on purpose, so a caller can't tell "not yours"
  from "unknown" apart. `reorderRoute` (SCRUM-210) replaces a route's whole order at once: unlike
  `assignToRoute`'s watermark, it rewrites positions as a clean `1..n`, and rejects (via
  `InvalidStopOrderException`) a list that repeats a student or doesn't contain exactly the
  route's current stops. Setting an address — at creation (SCRUM-213) or via the update endpoint
  (SCRUM-211, via `geocoding.service.Geocoder`) — re-geocodes it, unless `manualPin` is set, in
  which case the pin is never touched regardless of what the address becomes; a failed or empty
  lookup clears any previous (non-manual) pin rather than leaving it pointing at the old address.
  `updateLocation` (the hand-correction endpoint) sets `manualPin = true`. A brand-new student
  never has a manual pin yet, so `addStudent` geocodes unconditionally when given an address.
  Bulk import (SCRUM-300, `docs/contracts/students-import.md`): `POST /api/head-of-transport/students/import` answers one result per row
  (200 even when every row is rejected). `StudentService.importStudents` checks the request as a whole first (1 to 500 rows, a row number
  of 1 or more on each, no repeated row number: `InvalidImportException`, a 400 keyed `students`), then each row on its own: the same
  `CreateStudentRequest` constraints as single create through an injected `Validator` (one message per field, "is required" wins), then a repeat
  of an earlier row of the request (named by its row number; letter case compared by the database through `StudentRepository.nameKey` (one query per valid row, keys compared in memory), so
  it agrees with single create's `...IgnoreCase` query), then the roster. The created rows are saved together in the one transaction, in
  request order, with no address, route or parent and no geocoding. `dto/CleanText` is the one trim (non-breaking spaces and a leading byte-order
  mark too) for single create and import. Length limits on `CreateStudentRequest` (names 100, grade 50) make a too-long value a field error
  instead of a 500 (SCRUM-299), and an empty phone passes the format pattern so a blank one only ever gets "is required". Known limits: the duplicate
  check is read-then-write with no unique index (two imports at once can create the same student), and wrong-typed values (`"row": "5"`)
  follow Jackson's defaults, unverified.
- `routes` — a school's routes (SCRUM-208), which students ride each one (SCRUM-209), their
  hand-set order (SCRUM-210), and each stop's arrival time (SCRUM-212), under
  `/api/head-of-transport/routes`. A vehicle or driver can be on at most one route (checked in
  `RouteService`, backed by a unique constraint on `Route` as the race-condition backstop); an
  inactive vehicle or deactivated driver can't be assigned (there's no deactivate endpoint for
  drivers yet; the check exists for when one lands). Adding a student checks capacity against the
  route's current occupants before resolving the student (so a full route 409s even for an
  unknown student id, and re-adding a student already on this exact route skips the check — no
  new seat taken), then only an active student can be added, and a student already on another
  route is moved rather than rejected. Putting a smaller vehicle on a route that already has more
  students than its new seats is the same 409 (SCRUM-241, `editRoute`, checked only when the
  vehicle actually changes — a rename or driver-only change never rechecks it, so a route that
  somehow is already over capacity can still be renamed). Deleting a route releases its students
  (`StudentService.clearRoute`) so none are left pointing at a dead route id.
  `studentCount`/`seatsLeft`/`stops` are computed fresh from `StudentService` on every response,
  never cached on `Route`. Each stop's `arrivalTime` (`RouteService.schedule`) uses
  `routing.service.RouteTimings` over only the pinned stops, in position order, and is null for
  every stop when the school's arrival time isn't set, no stop has a pin, or the computed
  schedule isn't drivable (`Timing.startsTooEarly()`) — the contract treats "would start before
  06:00" the same as "no schedule" rather than publishing an unrealistic one. Depends on
  `vehicles` (`VehicleService.getOwnedVehicle`), `drivers` (`DriverService.getOwnedDriver`),
  `students` (`StudentService`) and `routing` (`TravelTimes`, `RouteTimings`) for eligibility and
  timing, and `schools` (`SchoolSettingsService.getTimes`) plus the
  `schools.config.SchoolLocationProperties` (`wassel.school.latitude`/`longitude`, required — the
  app refuses to start without it) for the `Route.school` block. Response shapes follow
  `docs/contracts/routing.md`. `RouteService.findStudentRoute` (SCRUM-238) is for the `absences`
  module: a student's route and their 1-based display position among its stops (from
  `StudentService.listOnRoute`'s order, not the raw `stopPosition` watermark), or empty if
  they're not on a route — including if their route vanished between the lookup and this call,
  treated the same as "no route" rather than a 404 naming a route the caller never asked about.
  Optimization (SCRUM-203): `propose` asks `routing.service.RouteOptimizer` for an order and saves it as the
  route's one pending proposal (`entity/RouteProposal`, table `route_proposals`, unique `route_id`; it holds
  the route's order when it was made, `baseOrder`, and the suggestion, `proposedOrder`). Every propose
  that gets as far as the optimizer clears the old proposal first, even when the new answer is infeasible
  (then nothing is saved and `id` is null); one rejected with a 409 for no stops, no school arrival time
  or an unpinned stop leaves it alone. Two proposes at once end in a 409 from the unique key. `current` comes from the same
  `schedule` the route's own arrival times use. `applyProposal` claims the proposal with a bulk delete
  that reports how many rows it removed (`RouteProposalRepository.claim`), so two applies can't both win
  and the loser gets the 404 of a proposal that is gone; it then answers 409 if the route's ordered student
  ids differ from `baseOrder` (that rolls the claim back, so the proposal stays), saves the replaced order
  as a `RouteVersion` (`route_versions`) and calls `StudentService.reorderRoute`. Discarding an unknown or
  already-gone proposal is a 404, like apply. Versions are only stored: nothing lists or restores them
  yet, and a manual reorder (SCRUM-210) doesn't make one. Orders are comma-joined ids in a `text` column
  (`UuidListConverter`), not a join table or `uuid[]`, so the column stays a plain type that Hibernate and the
  Flyway migrations describe the same way. Deleting a route deletes its proposal and versions in `RouteService.deleteRoute`
  (there are no foreign keys). Known limit: a manual reorder or student change that commits between
  apply's comparison and its write is overwritten; closing it needs a route-row lock that every
  stop-changing method also takes. The solve runs inside the propose transaction (at most 2 s, plus up to the road provider's 3 s timeout when the
  matrix is not cached).
  Generate all (SCRUM-207): `RouteGenerationController` under `/api/head-of-transport/routes/generation` (generate, apply,
  discard) and `RouteGenerationService`, mirroring SCRUM-203 with one proposal per school (`entity/FleetProposal`, table
  `fleet_proposals`, unique `school_id`; its planned routes are `FleetProposalRoute` rows; migration V5). `collect` reads the
  school once (active students, routes with their members, vehicles, drivers, arrival time) and both generate and apply use it.
  A vehicle is planned when it is active and its driver is ACTIVE: the driver of the route it is already on, or else its
  assigned driver, who must not be on another route. Other active vehicles are `excludedVehicles` with a message, so an INVITED
  driver is excluded here although `RouteService` accepts one. `generate` is not transactional: it reads and saves in two
  `TransactionTemplate` transactions around `FleetPlanner.plan`, and a `ConcurrentHashMap` set allows one generation per school
  at a time (409, this process only). The proposal keeps a fingerprint, four SHA-256 prefixes (students with pins, planned
  vehicles with capacity and driver, routes with members in order, arrival time). `apply` claims the proposal (a second apply is
  a 404), recollects, and answers 409 naming the parts that differ (the claim rolls back, so the proposal stays); a student who
  is gone or inactive by the time they are placed gets the same 409, not the student module's 404. Generate's save deletes the
  proposal row before its route rows, the order apply and discard use: the other order deadlocked against an apply on PostgreSQL
  (reproduced by replaying both transactions in two sessions). It updates the
  route of a planned vehicle (name and driver kept) or creates one (`<plate> morning run`, the vehicle's assigned driver) with
  `routeRepository.saveAndFlush`, not `RouteService.createRoute`, because that swallows `DataIntegrityViolationException` and a
  failed flush would poison the surrounding transaction. Then `StudentService.placeOnRoutes` replaces each written route's students
  (releases them, then positions 1..n, moving a student off any other route) and the answer is `RouteService.listRoutes`. Routes of
  vehicles that are not planned are left alone. Active students without a pin are `unplaced` with `NO_PIN`, a `RouteOptimizer.Code`
  only this endpoint produces. There is no undo: apply logs the previous studentId:routeId:position map at INFO. Known limits: a
  manual edit that commits between apply's comparison and its writes is overwritten (as in 203); single-route proposals are not
  cleared by an apply (a stale one answers 409 on its own); generating 150 students on 10 vehicles took 13.5 s on straight-line
  times and applying 0.26 s, and each generate can spend road-provider requests (about one for the fleet, none above 58 students,
  plus one per route, when uncached). Not checked: the deployed proxy's timeout for a request that long. A planned vehicle
  that the solver gives no students but whose route has students is listed with no stops and those students in `leaving`, and
  apply empties that route (`placeOnRoutes` with an empty list). Still not shown: a route of an excluded vehicle that a moved
  student leaves (the contract's known limit). Independent tests (SCRUM-216, by Moustafa):
  `RouteGenerationCriteriaTests`, written from the ticket, not from `RouteGenerationControllerTests` or
  `FleetPlannerTests` (the author's own suites for this and SCRUM-206). Besides re-checking the AC's four rules through
  a fresh set of scenarios, it adds coverage neither existing suite had: two `generate` calls for the same school at
  once, which the service already guards against (a `ConcurrentHashMap` key per school) but nothing exercised — the
  second now reliably gets 409 while the first is still solving a 60-student fleet, and the guard releases correctly
  once it finishes.
- `routing` — the contracts the route features code against (SCRUM-201) and the solver behind them
  (SCRUM-202). `service/RouteOptimizer` orders one route's stops and `service/TravelTimes` gives a
  driving-time matrix between points, so the road provider client (SCRUM-204) plugs in without its
  callers changing. `StraightLineTravelTimes` (30 km/h, rounded up to whole minutes) is the stand-in
  and the fallback.
  Road times (SCRUM-204): `OpenRouteServiceTravelTimes` is the `@Primary` `TravelTimes`; it posts to
  OpenRouteService's matrix endpoint (`driving-car`, longitude first, seconds rounded up to whole minutes) with
  the key from `ORS_API_KEY` in the `Authorization` header (never a query parameter, because
  `RestClientException` messages carry the URL and are logged). A blank key is not an error: the client logs one
  warning at startup and never calls out, so local runs and CI get straight-line times (the `test` profile blanks
  it so an exported key can't change test numbers), but `docker-compose.staging.yml` refuses to start without it.
  Every ordered pair is cached in memory, keyed to 1e-5 degrees (about 1 m; also what is sent), and not persisted:
  a restart costs the first request per route, and ORS durations don't depend on traffic so nothing expires. When
  any pair of a request is missing the **whole point set** goes in one request, not only the missing pairs: the
  free plan (40 a minute, 500 a day, about 3,500 routes so at most 59 points a request) counts requests, and one new
  stop would otherwise need two, its row and its column. So "each pair is requested at most once" holds as "a route
  whose pairs are all known never calls the provider". A `null` cell (no route) takes the straight-line value and is
  cached. It never throws and caches nothing from a failed or malformed answer. If any pair is still unknown after a
  fetch, the **whole** matrix is straight-line, never road legs mixed with straight-line ones (the mix made the optimizer
  answer `ARRIVAL_TIME_UNREACHABLE` during an outage), and the provider is left alone for 60 s after a 429, a 5xx or a timeout (a route response waits on this while it
  holds a database connection, so a dead provider must not cost each request a timeout, hence the 3 s `timeout`),
  and for 1 h after a 401/403 (quota used up or a wrong key; not told apart on purpose). Any other 4xx, or more than
  59 distinct points, leaves only that point set alone for an hour, so one pin more than 350 m from a road can't use
  up the day's quota by being asked about on every page load. Moving the pin changes the set. One lock serialises
  provider calls, and the cache empties when it passes 100,000 pairs. Known limit: legs are rounded up one by one,
  so a long route of short legs reads longer than the drive. A route response or propose can wait up to that 3 s
  timeout on an uncached matrix, behind one lock, while holding its database connection. Checked against the real
  provider (2026-10-18, a free key): the key is accepted raw in the `Authorization` header, the live test passed with
  real Beirut road times, and the answer carries more than `durations` (`sources`, `destinations` with
  `snapped_distance`, `metadata`), which is ignored. Its responses carry `X-Ratelimit-Limit: 50`, `-Remaining` and a
  `-Reset` 24 hours out, which reads as 50 requests a day for that key, not the 500 the plans page lists: unconfirmed,
  but it makes the cache and the pauses matter more. One 502 (an HTML gateway page) appeared once and did not repeat,
  and was handled as a failure. The real answers to a wrong key and to a pin with no road nearby were not checked; the
  401/403 and other-4xx handling above rests on the provider's documentation and forum reports. Independent tests
  for this client (SCRUM-215, by Moustafa): `OpenRouteServiceTravelTimesCriteriaTests` and
  `OpenRouteServiceApiKeyCriteriaTests`, written from the ticket and the `TravelTimes` contract, not from
  `OpenRouteServiceTravelTimesHttpTests` (Hashem's own suite). Found one narrow gap while reviewing: `fetch()`
  writes a point set's results to the cache inside the lock, but a caller reads its own just-fetched values back
  *outside* the lock; a different, concurrently fetched point set that trips the 100,000-pair cache clear in that
  gap can evict them first, so a fetch that actually succeeded falls back to straight-line for that one call.
  Needs the cache near its size limit and two different point sets fetched within microseconds of each other, so
  it is unlikely to matter for one school's worth of routes; flagged on the PR rather than fixed here or given a
  (necessarily flaky) test. `OrToolsRouteOptimizer` is the only `RouteOptimizer`: Google OR-Tools
  (`ortools-java`, native libraries loaded on the first solve), guided local search seeded with the
  given order (50 ms per stop, capped at 2 s) and never worse than that order. It asks for one
  matrix per route and checks capacity first. `RouteTimings` is the one place the arrival-time rule
  is written (backwards from the school's arrival time); the propose endpoint's `current` and the
  route's own arrival times must use it rather than redo the arithmetic. A first pickup before
  `RouteTimings.EARLIEST_FIRST_PICKUP` (06:00, a constant while there is one school) or before
  midnight makes a plan `ARRIVAL_TIME_UNREACHABLE`. Run the packaged jar once after upgrading
  `ortools-java`: the natives are extracted at runtime, and a container that mounts `/tmp` as
  `noexec` fails to load them.
  Fleet planning (SCRUM-206): `FleetPlanner.plan` splits students across vehicles and orders each route; it only
  proposes (the `routes` module's `RouteGenerationService` saves it, SCRUM-207). One OR-Tools model over one matrix assigns students within each vehicle's seats and a
  driving time of at most arrival − 06:00, with every student droppable at a penalty larger than any driving, then each
  route goes back through `RouteOptimizer` on its own matrix. Above 58 students the whole-fleet matrix is straight-line
  (the road client refuses more than 59 points without spending a request) but each route still gets road times; a route
  that fails 06:00 on its own times has its students reported `ARRIVAL_TIME_UNREACHABLE` rather than kept. Left-out
  students are `CAPACITY_EXCEEDED` when there are more students than seats, otherwise `ARRIVAL_TIME_UNREACHABLE`. The
  caller passes only pinned active students and vehicles that have a driver. The search is time-limited (50 ms a student,
  at most 5 s, plus up to 2 s a route; 12.5 s measured at 150 students), so answers vary between runs and tests assert
  rules, not exact splits; don't run it inside a transaction. A solver that finds nothing throws rather than report
  everyone unplaced. Other modules use `routing.service` only, never anything deeper, and `routing` imports
  no other module: it takes plain `Coordinate`s and ids so it does not depend on the routes
  entities. The JSON shapes, endpoint table and rules are in `docs/contracts/routing.md`, with
  samples in `docs/contracts/samples/routing/`; change them by pull request that tags the owners.
- `runs` — the daily runs (SCRUM-233): `GET /api/driver/runs/today` and `GET /api/head-of-transport/runs?date=`,
  shapes and rules in `docs/contracts/runs.md`. A run is one route, one direction, one date (`runs`, migration V7,
  unique on route + date + direction, no foreign keys). It stores only its own state and times: stops, vehicle,
  driver, `schoolTime` and the kind of day are read on every response, so a route edit, a driver swap or a holiday
  added later changes the run at once. Runs are created only when today's are asked for, by
  `RunRepository.createMissing`, a native `INSERT ... ON CONFLICT DO NOTHING` (catching the unique-key violation in
  the same transaction would poison it on PostgreSQL), so any number of simultaneous requests end with two rows per
  route; the driver's request creates their own route's runs, the head's every route's. Other dates only read, and a
  deleted route's runs stay as rows nobody lists. "Today" is `LocalDate.now(clock)` with the `Clock` bean of
  `common/config/ClockConfig` (`Asia/Beirut`); tests move it with `common/MutableClock`, because Saturday and Sunday
  are `HOLIDAY` and a test on the real date would fail on a weekend. The morning stops come from one read:
  `RouteService.findRouteOfDriver` returns the driver's route with each stop's arrival time and guardian from a single
  `StudentService.listOnRoute`, so order, times and phones cannot disagree after a reorder (SCRUM-233 review). That lookup
  and `driverDay` are deliberately not `@Transactional`, because the arrival times may wait on the road provider (3 s) and
  a transaction around it holds a connection; `driverDay` uses a `TransactionTemplate` only around `createMissing` and the
  read of the runs. `routes/config/TravelTimeWarmer` (not in the `test` profile) calls `RouteService.warmTravelTimes` on its
  own thread at startup so the road-time cache is not empty for the first requests after a restart. The afternoon is that
  list reversed with no times; each run shows its own confirmations. `routes` declares `service/ActiveRunGuard` and
  `RouteService` calls it before changing a route's driver or vehicle (`editRoute`), before deleting a route (`deleteRoute`, SCRUM-284: `blockReasonForRouteDelete`, because a route deleted mid-run left the run in progress with nobody able to end it) and before a student leaves their route
  (`addStudent` onto another route, `removeStudent`); a block is `ActiveRunConflictException`, a 409 with the guard's text.
  `runs/service/RunActiveRunGuard` implements it (its own class, so `RunService` and `RouteService` do not need each other's
  beans); only today's `IN_PROGRESS` runs block a route change, and a student with any confirmation on one blocks a move
  (`studentOnBus` returns data, `RouteService.requireNotOnABus` writes the 409 text with the name, the route name and the
  time in the `Clock` zone). Applying generated routes (`placeOnRoutes`) is not guarded. `RunService.driverRun` builds one whole run
  with stops, which start, end and confirm answer with. `runs` reads other modules through
  `RouteService.findRouteOfDriver` and `listRoutes`, `AbsenceService.absentStudentIds`, `DriverService.findDriverIdForUser`,
  `HolidayService.isHoliday`, `HalfDayService.isHalfDay` and `SchoolSettingsService.getTimes`. A half-day afternoon run has `schoolTime: null` (no half-day dismissal time
  exists). `absent` (SCRUM-239) is this route's students with a live absence for today, from
  `AbsenceService.absentStudentIds` (one query for the whole roster, never the repository), read fresh on every fetch so a
  same-day report or cancellation shows on the next one. `counts.absent` is the stops with `absent: true` and no
  confirmation (a confirmation wins, contract), the same on the head of transportation's stop-less `RunSummary`
  (SCRUM-260): `RunService.runsDay` has no stops to filter, so it reads each route's roster (one route with a run
  today, one read each) and checks them against one batched `AbsenceService.absentStudentIds` call instead. The
  head's separate list (`GET /api/head-of-transport/absences`, from the `absences` module) is its own endpoint,
  unrelated to this count.
  Confirmations (SCRUM-235): `PUT /api/driver/runs/{runId}/students/{studentId}/confirmation` (`RunService.confirm`,
  `run_confirmations`, migration V8: unique on run + student + status, no foreign keys). One row per status, kept as
  history; the latest is the highest status (`ConfirmationStatus` is declared in rank order), not the newest row. `confirm`
  finds the route outside any transaction (like `move`), then in one `TransactionTemplate` locks the run row
  (`RunRepository.findLockedBySchoolIdAndId`, the codebase's first row lock: it orders a confirmation against another
  of the same student and against the run ending), checks the student, the state and the transition table, and inserts with
  `ConfirmationRepository.insertIfMissing` (`ON CONFLICT DO NOTHING`). The time is read after the lock. A status the student
  already has is 200 with no change even if a later one exists. A student confirmed on a run who has left the route is
  appended last with `removedFromRoute: true`, details from `StudentService.getStudent`. `counts` come from the latest
  confirmations, and both the driver's runs and the head's list count such students in `students` (the head's list reads
  their current routes in one `StudentService.findRouteIds`). Tests hold the run lock in another transaction to prove
  `confirm` takes it before its checks, and that it and the run ending wait for each other. `ConfirmationStatus` order
  is pinned by a test, because "latest" depends on it.
  Offline replay (SCRUM-263): the same endpoint takes an optional `clientRequestId` (UUID, one per tap, resent unchanged),
  one item per request, so the HTTP status is the item's result (table in the contract's "Offline replay"); no batch
  endpoint, no new role-matrix row. Keys live in `confirmation_keys` (migration V13, `ConfirmationKey`,
  `ConfirmationKeyRepository`, unique on driver user + key, no foreign keys, never pruned), one row per key so a double tap's
  second key is remembered too. Inside `confirm`'s transaction, after the run is locked and found to be the driver's today:
  a key this driver already used for the same run, student and status returns 200 with nothing written and skips the state
  checks (so it answers after End run or a later status); a different run, student or status is
  `ConfirmationKeyReusedException` (422). Otherwise the usual checks run and the key is saved on every path that answers 200,
  *before* the confirmation row (`insertIfMissing` returning 0 means another request of the driver, on another run, committed
  the same key first: same tap is fine, else 422 and the transaction rolls back), so a 404/409 stores no key. The time is still
  the server's, so a replayed tap carries its sync time. Tests: `ConfirmationReplayTests` (shares `RunControllerTests`' context
  and reads the two new samples). A migration number is taken at merge: V10 to V12 were claimed by open PRs when this was
  written.
  Start and end (SCRUM-234): `POST /api/driver/runs/{runId}/start` and `/end` (`DriverRunController`, `RunService.start`/`end`
  over one `move`), no migration (`started_at`/`ended_at` were in V7). `start`/`end` are not `@Transactional` (the route lookup can wait on the road provider): `move` finds the route first, then does the checks, the update and the re-read in one `TransactionTemplate`. The move is `RunRepository.markStarted`/`markEnded`,
  a conditional `UPDATE ... WHERE school AND state = <expected>` (the `LoginCode` pattern, no `@Version` or lock), so
  simultaneous requests keep the first time; `move` then re-reads the run (the update clears the persistence context):
  already in the target state is a 200 that changes nothing, any other state is
  `RunStateConflictException` (409, the detail names the state). The answer is built from that re-read, so the times are the
  stored ones, and is `driverRun`, the whole run with stops. **A driver may act only on a run they could see in their
  today's list right now**: one of today's runs on their own route, on a day that is not a holiday. Anything else (another
  driver's or school's, unknown, yesterday's, hidden by a holiday added later) is one `RunNotFoundException` (404), so
  nothing reveals which (written into `docs/contracts/runs.md`, Run states and Errors). The cost is known and accepted: a run started and not ended before midnight in Beirut, or on a day that
  becomes a holiday, can no longer be ended by the driver and stays `IN_PROGRESS` (the contract's "stays that way"), and a
  repeated end that arrives after midnight is a 404, not the usual 200. A start racing an end on the same run can get a 409
  `FINISHED`. Confirmations follow the same rule: `confirm` finds the route with `routeOf`, then locks the run and checks it is
  that route's run for today.
  Reassignment (SCRUM-264): `POST /api/head-of-transport/runs/{runId}/reassignments {driverId, fromDriverId, reason?}` and
  `GET .../reassignments` (`HeadOfTransportRunController`, `RunService.reassign`/`reassignments`, table `run_reassignments`,
  migration V14, no foreign keys; rules in `docs/contracts/runs.md`). It changes **the route's** driver from
  now on (both of today's runs, every later day); the run and its confirmations are not touched, and the audit rows are the
  record of who drove when (a run's list is every row of its route on its date, so the afternoon run lists a change made
  through the morning one). Only today's `NOT_STARTED`/`IN_PROGRESS` runs (409 otherwise); the replacement must be `active`
  and on no other route; a `driverId` the route already has is a 200 that records nothing; `fromDriverId` is required and a
  mismatch is a 409 naming the current driver (`RouteDriverChangedException`). **Lock order: a route's run rows (id order,
  `RunRepository.findLockedBySchoolIdAndRouteIdAndRunDateOrderByIdAsc`), then the route row.** `reassign` and
  `RouteService.deleteRoute` (SCRUM-284: `blockReasonForRouteDelete` reads today's runs with their locks, then the route
  row is locked, so a start waits for the delete or the delete for the start) are the only paths that take both.
  `reassign` does it in one `TransactionTemplate` (it is not `@Transactional`, and the answer is built after the commit
  from `runsDay`); `editRoute` and the capacity paths take vehicle then route and never a run. `RouteService.reassignDriver`
  writes the driver and skips `ActiveRunGuard` (changing the driver mid-run is its point); the unique constraint on the
  route's driver is the backstop (`lostRace`; the write is the one-statement `RouteRepository.updateDriverId`, because a failed
  entity update is repeated by Hibernate and logs a spurious "transaction is aborted" error). **Ownership is re-checked under the run's lock** in `start`, `end` and
  `confirm` (`RunService.lockOwnedRun`, `RouteService.findDriverIdOfRoute`, a scalar read so no stale cached `Route`): the
  driver was found on the route before the lock, so a reassignment that committed while their request waited gives them a
  404 instead of a write. **Every driver write to a run takes `lockOwnedRun` first**: a new one (SCRUM-261's location
  sharing, SCRUM-263's replay of queued confirmations) must go through it too, or an in-flight request from the old driver
  can still write after a reassignment commits; `runs/service/DriverWritesRecheckOwnershipTests` (a source-level check on `RunService`) fails when a driver write locks the run any other way, when a replay looks up its key before `lockOwnedRun`, or when `reassign` does not call `stopSharing`. Known limits: `PUT /routes/{id}` still changes a driver without an audit row; no swap of two
  routes' drivers in one call; location sharing is withdrawn by `reassign` (`stopSharing` on every run of the route today); no notifications (SCRUM-268). Tests: `RunReassignmentTests`, `RunReassignmentDayTurnoverTests`, `RunOwnershipRecheckTests`.
  Live location (SCRUM-261): `PUT /api/driver/runs/{runId}/location-sharing` (the driver's opt-in or withdrawal, per run),
  `PUT .../location` (the latest position, 204), `GET /api/parent/children/{studentId}/bus-location` and
  `GET /api/head-of-transport/runs/locations`; rules and samples in `docs/contracts/runs.md` "Live location". One row per run in
  `run_locations` (migration V10), kept as the latest position only, and created only by the opt-in (`RunLocationRepository.startSharing`; a repeat by the driver already sharing changes nothing),
  so a late position after a withdrawal or the end matches no row and can never bring it back: `savePosition` is one conditional
  `UPDATE ... WHERE sharing AND driver_id = <this driver>` (0 rows is the 409 "Location sharing is off"). The opt-in takes the run row
  lock like `confirm`, so it and the run ending wait for each other; `move`'s end calls `stopSharing` in the same transaction as the end. A position
  is `LIVE` up to 60 s old, `STALE` up to 5 minutes, and then not shown (`RunLocation.LIVE_FOR`/`SHOWN_FOR`, constants, not settings);
  age comes from the server's receive time only, the phone's clock is never read. `LocationPurge` (`@EnableScheduling`, not in the `test`
  profile) empties positions past 5 minutes every minute, which also covers a run nobody ends. `recordLocation` finds the route with
  `RouteService.findRouteIdOfDriver`, not `findRouteOfDriver`, because it runs every few seconds and must not build stops or road
  times. A parent gets the position only while `todayRunStatus` gives their child a non-null `stopsLeft` (so not after pickup, drop-off,
  skip or absence), and never a reason for `UNAVAILABLE`. Known limits: no throttle on how often a position may be sent, no history,
  the driver's consent does not survive a driver change (`reassign` calls `stopSharing`, SCRUM-264), and a browser pauses
  GPS when the phone is locked, so `STALE` is common on real phones.
  Live ETA and stop progress (SCRUM-262): no endpoint and no migration of its own, only new fields on the two reads above
  (`BusLocation.stopsLeft/plannedTime/estimate`, `RunLocation.remainingStops/nextStop`; rules in `docs/contracts/runs.md`
  "Live ETA and stop progress"). `RunService.childBusLocation` and `locationsToday` read each route once with
  `RouteService.findStops` (stops in order, with pins and morning arrival times) and take the stops still to do from the same
  `pending`/`isDone` as `stopsLeft` (`toDo`, afternoon reversed), so the progress follows the same rules as the parent's `todayRun` (the two are separate reads, so a confirmation between them shows on the next poll).
  `LiveEta.estimate` adds the legs bus, each stop still to do, target with `StraightLineTravelTimes` (30 km/h, whole minutes
  rounded up per leg; `LiveEta` takes that type, so it cannot be handed the road client): a moving bus is a new uncached point
  every few seconds and the provider's free quota is small. The planned times still come from the route's cached schedule
  (`RouteService.findStops`, not `@Transactional`, empty for a deleted route), which asks the provider only when a pin is new,
  never per poll; `ParentService.busLocation` is not `@Transactional` either, so a cold cache never holds a connection. An estimate exists only while the position is `LIVE` (`RunLocation.LIVE_FOR`,
  the one freshness threshold), starts from the fix's receive time and is never earlier than the answer, so `secondsAway` is
  never negative. A stop without a pin adds no leg and, as the target, gives no estimate. `plannedTime` is the morning
  `arrivalTime` only and is never used to compute the estimate. The head's list now also drops a run whose route has been
  deleted (the contract already said such runs are not listed), and the parent read answers `UNAVAILABLE` if the route goes
  between its reads: `findStops` is empty rather than throwing, because `runs` must not import `routes`' exceptions. Known limits: the estimate runs early (straight lines, no time at stops), a passed but
  unconfirmed stop still adds a leg, and per-stop lists and a delay value are left out (lateness is the inbox's, SCRUM-268).
- `attendance` — the attendance history and the pickup/drop-off audit (SCRUM-265): `GET /api/parent/children/{studentId}/attendance`
  and, for the head of transportation and the admin (read-only, same URLs, filters and limits, the school from the session; SCRUM-277), `GET /api/head-of-transport/attendance` (one row per student and run) and
  `.../attendance/audit` (one entry per stored confirmation). Shapes, rules and samples are in `docs/contracts/attendance.md`.
  Read-only, no migration: the audit is `run_confirmations` itself, which is append-only and keeps every status
  (`ConfirmationRepository.attendanceRows`/`auditRows` and their counts, native SQL over `runs` and `run_confirmations`,
  reached through `RunService.attendance`/`audit`). `from` and `to` are required (a missing one is a 400 from the global
  `MissingServletRequestParameterException` handler in `common`, `errors: { from: "from is required" }`), inclusive, filter on
  the run's date (never the moment recorded), at most 62 days, meant to match the range words of the transport totals report
  (SCRUM-271, PR #152 while it is open), so a follow-up should unify the two range exceptions (`InvalidAttendanceQueryException`
  here, also used for `page`, `size` and a repeated parameter) and add a test that the totals equal the rows. The status of a row is the
  highest one recorded (`AttendanceRecord.status()`), not the newest time, as in `ConfirmationStatus`. Head endpoints page
  with `page`/`size` (own `AttendancePageResponse`, never Spring's `Page`; a page and its count run in one `REPEATABLE_READ` transaction in `RunService`) and optional `studentId`/`routeId` (a foreign or
  unknown id is a 404, not an empty list). The parent endpoint checks the range, then `StudentService.findChildOf` (404
  "Child not found." for anyone else's child, by the link as it is now), and returns only date, direction, status and the three
  times: no run, route, driver or other child. Runs of a deleted route stay, with `route.name` null (`RouteService.findRouteNames`
  has no entry for them); a confirmation whose student is gone is a 500 that names the run and student in the log, never a skipped row. Times are when the server
  recorded the tap (the sync time for an offline replay); no driver and no client time are shown, and there is no rows CSV yet.
  Own `AttendanceStatus`/`AttendanceDirection` enums are mapped by name from `runs`' (a test keeps the names equal), so no `runs`
  entity is imported. Depends on `runs`, `students` and `routes` through their services; nothing depends on it.
- `absences` — a parent reports and cancels a child's absence for one day or a date range; a head
  of transportation lists who is absent on a given date (SCRUM-238). Shapes, endpoints and rules
  are in `docs/contracts/runs.md` (owned jointly with the `runs` module, SCRUM-232/239); build
  against that, not against `runs`' code — this module never reads `runs`. `entity/Absence` never
  stores `cancelled` by a physical delete: cancelling an absence that hasn't started yet
  (`fromDate` today or later) sets `cancelled = true`, kept as history the same way a used
  `PasswordToken` or claimed `RouteProposal` stays a row; one already in progress (`fromDate`
  before today, `toDate` today or later) has `toDate` shortened to yesterday instead, so the days
  already gone by stay recorded as a real, un-cancelled absence. Every query filters
  `cancelled = false` explicitly, so a cancelled absence behaves as "gone" everywhere without
  being deleted. The overlap rule (an exact repeat of an existing absence is idempotent — 200,
  nothing written; any other overlap is 409, naming the absence it conflicts with) is checked in
  `AbsenceService` for the message and the 200-vs-201 decision; the real guarantee that no two
  overlapping, non-cancelled absences for one student can ever exist — across however many app
  instances race to insert one — is a PostgreSQL exclusion constraint (`V6__absences.sql`,
  `EXCLUDE USING gist` over `student_id` and `daterange(from_date, to_date)`, needing the
  `btree_gist` extension the migration creates), the same backstop role the unique constraints on
  `routes`/`school_holidays` play for their own check-then-insert races. Reporting and cancelling
  first take a per-child PostgreSQL advisory lock (`AbsenceRepository.lockStudent`, SCRUM-258;
  advisory because there may be no row to lock yet), so two requests for one child at once run one
  after the other and the second gets its normal answer (200 for an exact repeat, 409 naming the
  overlap). Without it, two racing inserts could deadlock on the constraint and answer 500
  (SCRUM-236's BUG-1). The `DataIntegrityViolationException` catch (a plain 409 asking the client
  to retry) stays as a backstop. `AbsenceService.absentStudentIds` (SCRUM-239) is for `runs`: which of a route's students
  have a live absence on a given date, one query for the whole roster rather than one per student.
  Depends on `students`
  (`StudentService.findChildOf` for parent ownership of a `studentId` path variable,
  `StudentService.getStudent`/`getRouteId` for the head of transportation's list) and `routes`
  (`RouteService.findStudentRoute`, added for this module: a student's route and their 1-based
  display position among its stops, from `StudentService.listOnRoute`, not the raw watermarked
  `stopPosition` column). "Today" is the shared `common.config.ClockConfig` bean
  (`Asia/Beirut`), also used by `runs`. Known limit: the exclusion constraint has no JPA
  `@Table(uniqueConstraints=...)` equivalent to declare on the entity (unlike the plain unique
  constraints elsewhere), so Hibernate's schema `validate` can't catch a dropped or renamed one —
  only the migration enforces it.
- `parent` — the signed-in parent's own children: route, driver, vehicle and expected pickup time
  (SCRUM-240), `GET /api/parent/children`. Shape and rules are in `docs/contracts/runs.md`. Its
  own module, not a subpackage of `students` or `routes`, because it also reads `runs`
  (SCRUM-237), and `runs` already reads `routes` — putting this inside either
  would make a cycle; nothing depends on `parent`. Run status (SCRUM-237): each child has `todayRun`
  (`{ direction, state, stopsLeft }`, `runs.dto.ChildRunResponse`, rules in the contract's "Today's run for a child"),
  from one `RunService.todayRunStatus` call for all the parent's children, which reads no road time. The ids come from `listChildrenOf`, which is
  what keeps a parent to their own children. It never creates a run: a direction with no row counts as `NOT_STARTED`
  (the shown run is the one in progress, else the first not started, else the afternoon one), null on a holiday or for
  a child with no route. `stopsLeft` counts the stops before the child that are neither done nor skippable (the
  contract's driver-screen definitions, afternoon in reverse order) and is null unless that run is in progress and the
  child is neither absent (without a confirmation) nor done. Both lookups are batched over the parent's children,
  `RouteService.findRoutesForChildren` and `RunService.todayRunStatus`, so the work grows with the number of routes,
  not children (`ParentRunStatusTests` compares statement counts for 1 and 6 children). `ParentChildrenController`, not
  `ParentController`, because `accounts.controller.ParentController` (the head of transportation's
  parent invite/list, a different endpoint) already takes that bean name. Stores nothing of its
  own: `ParentService.listChildren` reads `StudentService.listChildrenOf` (every child linked to
  the parent, ordered by first name — added for this module) and, for all of them at once,
  `RouteService.findRoutesForChildren` (route, driver with phone, vehicle, and the child's own
  arrival time from the same `RouteService#schedule` the route's own stops use, one read per distinct route), none when the
  child has no route — the same "no route" treatment `findStudentRoute` (`absences`) gives a
  vanished route.
- `addressrequests` — a parent asks to change a child's pickup address and the head of transportation decides it
  (SCRUM-269). Shapes and rules are in `docs/contracts/address-requests.md`. A new module because it has its own table
  (`address_requests`, migration V11, no foreign keys) and two controllers (`ParentAddressRequestController`,
  `HeadOfTransportAddressRequestController`); it reads and writes the student only through `StudentService`
  (`findChildOf`, `getStudent`, `updateAddress`, `updateLocation`), and nothing depends on it. The student's name and
  address and the parent's email are copied into the request, so it reads the same later. **One pending request per
  child**: `submit` takes the same per-student advisory lock as absences (`AddressRequestRepository.lockStudent`) before
  checking for a pending one, with a partial unique index (`status = 'PENDING'`) as the backstop. **A decision takes the
  request's row lock** (`findLockedBySchoolIdAndId`, like a run's confirmation), so two decisions of one request run
  one after the other and the second is a 409. `approve` runs in one transaction: it checks the student is active
  (409, the request stays pending), saves the address through `StudentService.updateAddress` (geocoded unless the student
  has a manual pin, exactly like the head's own edit) and, if the parent sent a pin, `updateLocation` (a manual pin),
  then marks the request approved. `reject` never touches the student, so it works for an inactive one too. A parent
  lists only the requests they sent for their own child. The status is stored as `PENDING`/`APPROVED`/`REJECTED` and
  sent lower case, like a student's; the `status` filter is parsed in the controller, an unknown one a 400 on `status`.
  Known limits are in the contract: a manual pin stays when the request has none, a request stays with the parent who
  sent it after a re-link, no withdrawing and no notification.
- `inbox` — a parent's inbox of what happened to their child on a run (SCRUM-267): `GET /api/parent/inbox?unread=`,
  `GET .../unread-count`, `POST .../{id}/read`, `POST .../read-all`. Shapes and rules are in `docs/contracts/inbox.md`.
  Its own module (table `inbox_events`, migration V12, no foreign keys); nothing depends on it and `runs` does not import
  it. `RunService.confirm` publishes `runs.event.ConfirmationRecordedEvent` (status and direction as text, so a listener
  imports no runs entity) **only when the confirmation row was newly inserted** (`ConfirmationRepository.insertIfMissing`
  now returns the row count), and `InboxService.recordConfirmation` listens in that same transaction: the confirmation
  and its entry exist together or not at all, which also means a failing listener would fail the driver's tap. The entry
  copies the parent linked to the child at that moment, the child's name and the run's direction; a child with no parent
  makes none. A unique key on run + student + type, with `INSERT ... ON CONFLICT DO NOTHING`, keeps a replay from making
  a second entry. Reading is scoped by school and parent in every statement; marking read is a conditional
  `UPDATE ... WHERE read_at IS NULL`, so a repeat keeps the first time, and another parent's entry is the same 404 as an
  unknown one. The list is the newest 50 (there is no paging or clean-up yet); the unread count is not limited to them.
  Notification preferences and late alerts (SCRUM-268), rules in `docs/contracts/inbox.md`: `GET`/`PUT
  /api/parent/notification-preferences` (`NotificationPreferencesController`). One row per parent in
  `notification_preferences` (migration V15), made by the first save
  with one `INSERT ... ON CONFLICT DO UPDATE`; a parent with no row has the defaults, supplied by
  `NotificationPreferencesResponse.DEFAULTS` (everything on, 10 minutes), so reading never writes. `PUT` replaces all five
  choices (`lateAfterMinutes` 5 to 60, also a table check). Its body is read strictly (`dto/StrictScalar`: a boolean or an
  integer exactly as JSON writes it, so `"true"`, `1`, `"10"` and `10.5` are a 400): Jackson converts those by default, and
  turning that off is left to this request, because doing it for the application would change every other endpoint. `InboxService.recordConfirmation` asks
  `NotificationPreferenceService.receives` before it inserts, so a type that is off makes no entry (nothing already there is
  touched, and the driver's tap is unaffected). Late alerts: `config/LateAlertJob` (`@Scheduled` every minute after the last
  run, not in the `test` profile, like `LocationPurge`) calls `LateAlertService.raise`, which asks
  `RunService.waitingStopsToday` for every child still waiting on a morning run in progress with a planned time (one
  `WaitingStop` each: the planned moment in the school's zone, and the live estimate for that stop, null unless the position
  is `LIVE`). `runs` only reads here and knows nothing of lateness; the rule is `LateRule`: the expected time (the estimate,
  else now) after the planned time plus the parent's minutes. So a stale or missing position never makes a delay, only the
  clock does. `raise` skips a stop that is not late by the shortest allowed minutes (5) before looking up any parent, then
  reads the child's parent and choices, and `InboxService.recordLate` inserts a `LATE` entry with the same
  `insertIfMissing` as every entry (unique on run, child and type), so any number of calls, retries or instances make one.
  One stop that fails is logged at ERROR and left for the next call; `RunService.waitingStopsToday` does the same for a
  school. `LiveEta.arrivals` is the one chain that gives the arrival at every stop (`estimate` is its entry for one stop).
  Known limits: morning runs only (no afternoon schedule), a run never started or not yet created is not watched, an alert is
  never withdrawn, and the head of transportation's "run not started" alert (SCRUM-77) is not built.
  Email delivery (SCRUM-283), rules in `docs/contracts/notification-delivery.md`: `GET /api/admin/notification-deliveries/summary?date=`
  (ADMIN, own school, counts only). Table `notification_deliveries` (migration V16, unique `inbox_event_id`, no foreign keys; V16 also adds
  `idx_inbox_events_created_at` on SCRUM-267's table). Email only, through `auth.service.Mailer` (so `inbox` now depends on `auth` and `users`).
  **Rows are found, not pushed:** `NotificationDeliveryService.deliverDue` (called by `config/NotificationDeliveryJob`, every 30 s, not in the
  `test` profile, and only when `NOTIFICATION_EMAIL_ENABLED=true`) inserts a delivery for every entry made in the last 60 minutes with one
  `INSERT ... SELECT ... ON CONFLICT DO NOTHING`, so the driver's confirmation transaction is untouched and a mail failure can never fail a tap.
  The service is deliberately not `@Transactional`: every repository change is one conditional statement in its own transaction and none is
  open during `Mailer.send`. `claim` (`UPDATE ... WHERE status = 'PENDING' AND next_attempt_at <= now`) counts the attempt and is what stops two
  instances or two ticks both sending. **At most once means against a crash:** a crash mid-send leaves a `SENDING` row that becomes `FAILED`/`INTERRUPTED` after
  5 minutes and is never sent again; a provider that accepts the email and then times out is retried like any error, so that email can arrive twice
  (a timeout type in `BrevoMailer` is the follow-up). Constants, not settings (as `RunLocation.LIVE_FOR`): 4 attempts, retried after 1, 5 and 15 minutes,
  `EXPIRED` when not sent within 60 minutes of the entry (the same 60 as the look-back, so turning the sender on never emails older entries), batch of 20.
  Every exception from `Mailer.send` is retryable (no permanent-vs-transient split: that is a follow-up in `BrevoMailer`, and the bound caps what a
  rejected address costs at 3 more calls). The parent, their enabled account, their choice and that the child is still linked to that parent are re-checked at send time (`SKIPPED`
  `NO_RECIPIENT`/`PREFERENCE_OFF`; a child moved to another parent after the tap keeps the entry with the first parent but sends no email); the child's first name is read then with `StudentService.getStudent`, because the entry stores only the full name.
  `NotificationDeliveryProperties` (`wassel.notifications.email.enabled`, `daily-cap`, default 150): the cap is counted from the table
  (the `attempts` of every delivery but a `SKIPPED` one, claimed since midnight in the school's zone, across the whole deployment, because the provider's limit is per account;
  assumed 300 a day on Brevo's free plan, unverified), and a due delivery over it is `SKIPPED`/`DAILY_CAP`. The cap check and the `claim` run in one short transaction under a Postgres advisory lock (`lockForCap`), so two instances cannot both take the last attempt; entries are sent oldest first (`discover` sets `next_attempt_at` from the entry's time). `deliverDue` never throws: a failure outside one delivery is logged as an error with the class only. The three scheduled jobs get `spring.task.scheduling.pool.size: 3` so a slow provider cannot hold up the late alerts. **Privacy:** the email has the first name,
  the type, the school-local time and a link (`DeliveryEmail`, pinned by `docs/contracts/samples/notification-delivery/email-picked-up.txt`); logs hold
  the delivery id, the entry id, the attempt and the exception's class only, never `e.getMessage()` (an SMTP error can hold the recipient) or the
  exception itself. No Micrometer and no new actuator endpoint (`HealthEndpointTests` stays): the summary is the monitoring (and, since SCRUM-290, `monitoring` counts the sends). Tests use a
  `RecordingMailer` (a real class that stands in for the provider and can refuse) through `DeliverySupport`, which empties the outbox and the inbox
  first because the sender looks at every school's entries. Known limits: see the contract (at most once against a crash only, a rejected address is retried, the cap counts attempts, English plain text, no unsubscribe link).
- `monitoring` — the platform health numbers for the admin (SCRUM-290): `GET /api/admin/metrics` (ADMIN). Shapes, rules and sample in
  `docs/contracts/admin-metrics.md`. A **leaf module** (imports no other module), so `auth` and `inbox` call
  `service/OperationalMetrics` without a cycle. It is our own small counter, not Micrometer/actuator: the only actuator endpoint stays
  `/actuator/health`. `config/RequestMetricsFilter` is the outermost servlet filter (`HIGHEST_PRECEDENCE + 10`, before Spring Security) and times
  every request with `System.nanoTime`: 5xx (or an exception, counted as 500) and 429 are counted, the latest 2,000 times feed an exact
  nearest-rank p95, `/actuator/*` and the metrics path are skipped, and failed sign-ins are counted from the answers (401 on login, 400 on
  2FA verify), so no other module needs a hook for them. `AuthService` calls `accountLocked()` where it logs a lock, and
  `NotificationDeliveryService` calls `notificationSent()` after a send and `notificationsFailed(n)` where a delivery ends `FAILED`
  (given up, expired, interrupted). **In memory: resets on a restart or redeploy, one instance only**, and the answer says so
  (`since`, `resetsOnRestart`). No admin page yet (a stretch of the ticket). Tests: `OperationalMetricsTests`,
  `RequestMetricsFilterTests`, `AdminMetricsControllerTests` (roles and a scripted run), and a row in `RoleAccessMatrixTests`.
  **Request log (SCRUM-305):** `config/RequestLogFilter` (`HIGHEST_PRECEDENCE + 5`, outside the metrics filter and Spring Security) gives every
  request an ID (rules and fields: README "Logs") and writes one INFO line per request; `service/RequestLogContext` (in the service layer so other modules reach it the usual way) owns the MDC keys
  (`http.request.id`, `user.id`, `user.roles`) with `begin`/`clear`, so a new key is cleared with the others (never `MDC.clear()`);
  `JwtAuthenticationFilter` adds the user through `RequestLogContext.signedIn` (an id and a role, never an email). `ActuatorPaths` is the one
  "is this actuator" rule shared with `RequestMetricsFilter`. `X-Request-Id` is in the CORS exposed headers, not the allowed ones. An exception that
  escapes the whole chain is logged by the filter at ERROR with the ID (Tomcat's own ERROR for it comes after the MDC is cleared). Known limits: a client-sent
  ID is kept as is, so it is not unique; requests Tomcat rejects itself have no ID or line; lines logged during Tomcat's `/error` re-dispatch and on other threads
  (scheduled jobs) have no ID; the path in the line is client-chosen text. Tests: `RequestLogFilterTests`, `RequestLogTests` (real app: 401/403/404,
  WARN correlation, user keys, secrets, validation not echoing values, parallel requests, CORS), `RequestLogRateLimitTests`, `NoGeneratedPasswordTests`.
- `roster` — pausing and archiving a student and placing a student on the best route (SCRUM-270):
  `PUT /api/head-of-transport/students/{id}/status`, `GET` and `POST .../students/{id}/best-route`. Shapes and rules are in
  `docs/contracts/roster.md`. A new module because both touch the students and the routes, and `students` never imports
  `routes`; it stores nothing and nothing depends on it. `RosterService.changeStatus` checks the change first
  (`StudentService.requireChange`: the one refused change is archived to paused, 409), then takes a student who is
  becoming `PAUSED` or `INACTIVE`, or who is going back to `ACTIVE` from another status (SCRUM-302: a legacy student can
  still be a stop), off their route (`RouteService.releaseFromRoute`, which refuses, 409, a student on a bus
  today exactly as `removeStudent` does) and sets the status, in one transaction, so a refusal never takes anyone off a
  route and a change either happens whole or not at all. The status column's check constraint was widened to
  `PAUSED` in V17; `INACTIVE` kept its name and means archived, so the roster filter, the frontend's `active | inactive` and
  every `status != ACTIVE` check (adding to a route, approving an address request, route generation) already treat a paused
  student as not active. Runs, confirmations and attendance hold plain ids, so nothing of a student's past is touched.
  Best route (`RouteService.bestRoutes`/`placeOnBestRoute`): for each route of the school with a free seat, one travel-time
  matrix over its pinned stops, the new pin and the school, then `RouteTimings.schedule` for every place the student could take
  (a stop with no pin is not on the schedule, so it is only a seat); the fewest added driving minutes wins, ties by route name,
  and a route whose first pickup would be before 06:00 whatever the place is skipped `STARTS_TOO_EARLY`, a full one `FULL`.
  `POST` locks the chosen route (`findLockedOwned`, SCRUM-259) and works its seats and schedule out again before
  `StudentService.assignToRouteAt` rewrites the stops as a clean 1..n, so two students cannot take the last seat. Known limits:
  one road-provider request per route with a seat (its cache serves known pairs), the other stops keep their order, no history
  of who paused whom, and going back to active leaves the student on no route.
- `reports` — the head of transportation's transport totals and their CSV export over a date range (SCRUM-271):
  `GET /api/head-of-transport/transport-totals?from=&to=` (head only) and `.../export` (head and admin, read-only, SCRUM-277:
  the role is on each method of `HeadOfTransportReportController`, not the class, so widening one read cannot widen the other).
  Shapes and rules are in `docs/contracts/transport-totals.md`. Stores nothing and nothing depends on it; `ReportService` reads three
  services, each one grouped query for the whole range (no per-day loop): `RunService.dailyTotals` (runs per date
  from `RunRepository.countByDate`, riders from `ConfirmationRepository.riderCountsByDate`),
  `AbsenceService.countAbsentStudentsByDate` and `StudentService.countOnRoutes`. A student's status on a run is their
  latest (highest) one, and each student counts once a day, so `total` is a sum of student-days, not different
  students; `studentsOnRoutes` is the roster now because a run stores no roster. Every date of the range is listed
  (zeros), the range is at most 62 days (400 on `to`), and the CSV is built from the same `TransportTotalsResponse`
  as the JSON with a final `TOTAL` row, so the two cannot disagree. The absence query counts by an integer offset
  from `from`, not `generate_series` over dates (that returns timestamps and would depend on the session time zone).
  Admin overview (SCRUM-276): `GET /api/admin/transport-overview?date=` (ADMIN, `AdminTransportOverviewController`,
  rules in `docs/contracts/admin-transport-overview.md`), one day: the day type, one row per route and direction,
  `studentsOnRoutes` and `figures`, which is `ReportService.totals` for that one day, so it is the head's own number (each
  student once a day, not the sum of the rows). `ReportService.overview` rejects a date after today or before `OVERVIEW_EARLIEST` (2020-01-01) (400 on `date`, through
  `InvalidTotalsRangeException`) and takes the rows from `RunService.runsOverview`. That method is **read-only and never
  creates a run**: it shares one private builder (`buildDay`, through `readDay`) with the head's `runsDay`, which still creates today's runs
  first. For **today only** a direction with no run yet is listed as `NOT_STARTED` (null `RunResponse.id`; `reports` maps
  to `OverviewRunResponse`, which has no id, date or location sharing, so the null never leaves); a past day lists only the
  runs that exist. The read is a fixed number of statements however many routes there are: `RouteService.listRoutes` reads the vehicles, drivers
  and student counts of all routes at once (`getOwnedVehicles`, `getOwnedDrivers`, `StudentService.countsByRoute`), and `buildDay`
  reads every roster in one query (`listIdsOnRoutes`); the head's `GET /routes` and `GET /runs` use the same two, and
  `AdminTransportOverviewTests.theNumberOfStatementsDoesNotGrowWithTheNumberOfRoutes` fails if a per-route read comes back. A wrong HTTP
  method on any endpoint is a 405 with `Allow` (`GlobalExceptionHandler`), not a 500. Known limits are in the contract (a route deleted
  during the day counts in `figures` but is not listed; rows and figures are separate reads). Tests: `AdminTransportOverviewTests`
  (real driver, parent and head endpoints; head parity, totals parity, no write, past/future/holiday, cross-school, sample keys).

## Where things go

- Cross-cutting code (used by every module, owned by none) goes in `common/`.
- Config specific to one module (e.g. JWT settings) goes in that module's own
  `config/`, not in `common/`.
- A genuinely new feature gets a new top-level module, not a subpackage of an
  existing one.

## Database schema (SCRUM-199)

- **Schema changes go in a migration, never in `ddl-auto`.** Flyway runs `src/main/resources/db/migration/V<n>__short_description.sql`
  on startup. `V1__baseline_schema.sql` is the schema as it was when Flyway was added.
- Changing an entity's columns, constraints or indexes means adding the next `V<n>` file in the same PR. Never edit a
  migration that has been merged: Flyway checksums them, so an edit stops every database that already ran it.
- `ddl-auto` is `validate` in every profile that runs on PostgreSQL (local, staging, production): Hibernate only checks
  that the entities match the schema, so a forgotten migration stops startup with a clear error instead of reaching users.
- Tests use the same setup (SCRUM-252): the `test` profile runs on a real PostgreSQL 16 in a Testcontainers
  container, Flyway runs every migration, and Hibernate validates the schema against them. So a green test run
  does prove the migrations are right, and a PostgreSQL-only bug fails CI instead of the deployed app.
- A local database made before Flyway existed is adopted as V1 automatically (`baseline-on-migrate` in `application-local.yml`).

## Exceptions

- Module-specific exceptions live in that module's own `exception/` package
  (e.g. `schools.exception.InvalidSchoolTimesException`).
- `common.exception.GlobalExceptionHandler` is the single place that maps
  exceptions to HTTP responses. It is the **only** code in `common` allowed to
  reference module classes (it `@ExceptionHandler`s module-specific exception
  types).
- Module code must not import anything from `common.exception`, not even for a
  Javadoc `{@link}`. If you need to describe how an exception is handled,
  say so in plain text instead of linking to `GlobalExceptionHandler`.

## Naming

Follow the existing `schools` module as the template, e.g. for a new `vehicles`
module: `VehicleController`, `VehicleService`, `VehicleRepository`, `Vehicle`
(entity), `CreateVehicleRequest` / `VehicleResponse` (dto).

## Dependencies between modules

- `users` is the foundational module. Any module may reference
  `users.entity.User` and `users.entity.Role` directly.
- Any other cross-module reference goes through the owning module's **service**
  layer, never its repository or entity classes directly.
- No circular dependencies between modules. `drivers` and `accounts` depend on `auth`; `auth`
  never imports them and publishes events (`auth.event`) instead.

## API boundary

DTOs live at the API boundary. Controllers must never return entities directly
— always map to a response DTO.

## Security

- **The one other open route is `GET /actuator/health`** (SCRUM-285), for the host's health check and uptime monitors.
  It answers `{"status":"UP"}` (or 503 `DOWN` when the database is lost) with no details, and it is the only
  actuator endpoint exposed over HTTP (`management.endpoints.web.exposure.include: health`). The mail check is off
  (`management.health.mail.enabled: false`) because it would open an SMTP connection that Railway blocks. It is not a
  controller, so it has no `@PreAuthorize` and no row in the role-access table; `HealthEndpointTests` is its test.
  Don't expose another actuator endpoint without a decision: `env`, `heapdump` and `beans` leak secrets and internals.
- Every endpoint has a `@PreAuthorize` check (`permitAll()` for the public auth routes,
  `isAuthenticated()` for `/me`). The only public routes are `POST /api/auth/login`,
  `/api/auth/2fa/verify`, `/api/auth/2fa/resend`, `/api/auth/logout`, `/api/auth/forgot-password`
  and `/api/auth/password`, listed explicitly in `SecurityConfig`.
- **A new endpoint goes into the role-access table in the same PR** (SCRUM-254). `security/RoleAccessMatrixTests`
  has one row per endpoint ("METHOD path" as the controller declares it, and who may call it: public, any signed-in
  user, or one role) and checks all five callers (admin, head of transportation, driver, parent, signed out): an
  allowed one must not get 401 or 403, a signed-in one without the role must get 403, a signed-out one 401. It reads
  every real endpoint from Spring and **fails if one has no row**, and fails for a row that matches no endpoint, so a
  forgotten access rule is caught by CI. If the endpoint takes a validated body, add a valid one to `VALID_BODIES`:
  Spring checks the body before the role, so a caller without the role gets 400 instead of 403 when the body is
  invalid. A mismatch the test finds is raised on the owner's PR or as a bug ticket, not fixed in the test.
- Auth is a cookie, so CSRF protection relies on `SameSite=Strict` plus the CORS allow-list
  (`CORS_ALLOWED_ORIGINS`). Frontend and backend must be served from the same site, and the
  frontend must call the API with `credentials: "include"`. If the cookie is ever relaxed, turn
  CSRF protection back on.
- Every query is scoped by `schoolId` (tenant isolation) — never trust a
  school/tenant id from the request; derive it from the authenticated
  principal. The exceptions are `password_tokens` and `login_codes`, which are looked up by the
  token itself, before any school is known.

## Logging

- Log through SLF4J (`@Slf4j`), never `System.out`.
- Errors a client causes (validation, conflicts, not found, forbidden) are logged at WARN
  in `common.exception.GlobalExceptionHandler`, message only. Unexpected failures are ERROR
  with the stack trace. Don't add logging to individual controllers for these.
- Output is ECS JSON (see `application.yml`), so put data in the message, not in
  free-text that needs parsing.
- Every line on a request thread carries `http.request.id` (and `user.id`/`user.roles` when signed in) from the MDC. Never log a value
  from a body, cookie or header, and never `e.getMessage()` of an exception that can hold personal data (a bean-validation message quotes the
  rejected value; an HTTP client's message can quote the address or coordinates): log the exception class, field names or an id instead.
  The one deliberate exception is `RateLimitFilter`'s first-refusal WARN, which writes the raw `X-Forwarded-For` so the proxy setup can be read off
  the log (SCRUM-288); it is an address, once per window.

## Tests

**Running them needs Docker running** (Docker Desktop on Windows or Mac): the tests start a PostgreSQL container
(`postgres:16`, pulled the first time). Then `./mvnw test` (or `mvnw.cmd test` on Windows) works as before; without
Docker the Spring tests fail at startup with "Could not find a valid Docker environment". CI's Ubuntu runners
already have Docker, so the backend job still just runs `mvn -B verify`. `application-test.yml` uses the
Testcontainers JDBC URL `jdbc:tc:postgresql:16:///wassel`, which starts one container on first use and shares it
with every test context in the run, so the schema is migrated once. All tests share that one database, so a test
that needs its own data should use its own school id or unique values, as the existing ones do. There is no H2
anymore: don't add it back, and don't add a test that depends on a table or column no migration creates.

**Coverage (SCRUM-151).** JaCoCo (`jacoco-maven-plugin` in `pom.xml`) records coverage during the tests and writes an
HTML report to `backend/target/site/jacoco/index.html` at the `verify` phase, so `./mvnw verify` produces it (plain
`test` does not). CI uploads the folder as the `backend-coverage` artifact and prints the number in the job summary.
**Floor (SCRUM-292):** the `check` execution of the same plugin fails `verify` when line coverage of the whole
backend is under 94.72% (two points below the 96.72% of 2026-11-22; precision corrected by SCRUM-295). The floor is never lowered; if a change drops
coverage, add tests. Definitions and daily readings are in `docs/quality/`.

**Independent tests of Moustafa's Sprint 3 work (SCRUM-236, by Hashem)**, written from the tickets and `docs/contracts/runs.md`,
not from the authors' own suites: `AbsenceCriteriaTests` (238), `AbsentOnRunCriteriaTests` (239),
`ParentChildrenCriteriaTests` (240), `VehicleCapacityCriteriaTests` (241) and `AccountLockoutCriteriaTests` (171). All but the
lockout class extend `common/CriteriaTestSupport` (the real app on the PostgreSQL container, `MondayClockConfig` pinning "today"
to Monday 2026-11-02, random school ids, no deleting, `inParallel` for requests at the same instant) and assert on HTTP
responses; the lockout class stands alone because it also watches the `Mailer` and the log. The classes that waited on a
story (241, 171) or on a bug fix (the two race classes) run in CI like the rest now that #107, #109, #110 and #111 are
merged. The lockout class's `@Nested WithAShortLock` sets `wassel.auth.lockout.*`, so it, `print = NONE` and the `Mailer`
spy each make a distinct Spring context on the shared test database; if "too many clients" appears, as in SCRUM-237, lower
`hikari.maximum-pool-size` for the test profile. Run one with `sh ./mvnw test -Dtest=<Class>` (`mvnw` is not marked
executable). Report and bugs:
`docs/testing/SCRUM-236/`.

**Independent tests of Moustafa's Sprint 4 work (SCRUM-266, by Hashem)**, from the tickets and `docs/contracts/` (inbox,
address-requests, transport-totals and their samples), not from `ParentInboxTests`, `AddressRequestControllerTests`,
`TransportTotalsTests` or the 268 suites: `ParentInboxCriteriaTests` (267), `AddressRequestCriteriaTests` and
`AddressRequestGeocodingCriteriaTests` (269), `TransportTotalsCriteriaTests` (271), and `NotificationPreferencesCriteriaTests`
and `LateAlertCriteriaTests` (268). The inbox, totals and late-alert classes extend `common/RunCriteriaSupport` (a fresh school per
test, runs driven through the real driver and head endpoints, entries made only by the driver's confirmation); the address-request
classes extend `CriteriaTestSupport`. Nothing under `src/main` changed and the only addition under `common/` is the 268 gate; the classes copy `inParallel` privately
(`TODO: use common.Parallel once #156 merges`). Address-request students always carry a manual pin so an approval never reaches the real
Nominatim; `AddressRequestGeocodingCriteriaTests` alone replaces `Geocoder` with `@MockitoBean`, which costs one more cached Spring
context (if "too many clients" appears, see the SCRUM-236 note above). The two 268 classes have no compile-time reference to PR
#158's code and switch themselves on through `common/Scrum268Gate` when the five classes #158 adds to `inbox` are on the classpath
(or with `-Dpending.SCRUM-268=true`, which on plain `develop` makes them fail, to show they can); if only some of the five are there
(a class renamed before the merge) the gate throws and both suites fail loudly instead of skipping for ever (`Scrum268GateTests`). The late job has no HTTP trigger, so they call
its `raise()` through the application context by name, and a missing class, bean or method fails the test instead of skipping it.
When #158 merges, delete `Scrum268Gate`, `Scrum268GateTests` and the `@EnabledIf` line in both classes, and check that both report `Skipped: 0`. One known finding stays as a test behind
`-Dknown-bug.SCRUM-268-coercion=true` (wrong-typed preference values are accepted); the other (an empty `?from=` counts as omitted) was settled by the contract in SCRUM-276 and `TransportTotalsCriteriaTests.anEmptyDateCountsAsNotGiven` runs in CI. Run one with `sh ./mvnw test -Dtest=<Class>`. Report and bugs: `docs/testing/SCRUM-266/`.

**Independent tests of the notification delivery (SCRUM-283, for Moustafa's S4-12 suite)**: the author's suites are
`NotificationDeliveryTests`, `NotificationDeliveryCapTests` (`inbox/service`), `NotificationDeliveryJobTests` (`inbox/config`) and
`AdminNotificationDeliveryControllerTests`. The sender has no HTTP trigger, so independent tests call `NotificationDeliveryService.deliverDue()` by
name and read the mail through a stand-in `Mailer`; rules to challenge from the contract alone: no second email across repeats, replays and
parallel senders, the cap across Beirut midnight, privacy of logs and the summary, the preference re-check, the 60-minute window and at-most-once.

**Independent tests of Hashem's Sprint 4 work (SCRUM-272, by Moustafa)**, written from the tickets and `docs/contracts/runs.md`, not
from the authors' own suites: `LiveLocationCriteriaTests` (261), `LiveEtaCriteriaTests` (262), `OfflineReplayCriteriaTests` (263) and
`DriverReassignmentCriteriaTests` (264), all in `runs/controller`, on `common/LiveRunCriteriaSupport` (a started three-stop trip, the
location calls, what a parent and the head read, `together` to release requests at the same instant) over `RunCriteriaSupport`. The
features they test (SCRUM-261 to 264) are all on `develop`, so every suite runs. `LocationRetentionCriteriaTests` (in `runs/config`) reads the
stored position, the one place that is not an HTTP answer, because an old position is simply not shown. One finding is kept behind `-Dknown-bug.SCRUM-261-coercion=true` (a text for a number,
or `"true"` and `1` for consent, are converted). Report and bugs: `docs/testing/SCRUM-272/`.

Tests mirror the main package structure: a test for
`main/java/com/wassel/backend/schools/controller/SchoolSettingsController.java`
lives at `test/java/com/wassel/backend/schools/controller/SchoolSettingsControllerTests.java`.
