# Wassel

Wassel is a web-based school transport management platform for private schools, covering Driver, Parent, Head of Transportation, and Admin roles. The platform enables efficient coordination of student transportation with real-time tracking and communication features.

## Project Structure

- `/backend` - Java/Maven Spring Boot service
- `/frontend` - Node/Next.js web application

## Getting Started

### Prerequisites

- Java 21
- Node.js 24+ (with npm) — required by the frontend's test tooling (Vitest, jsdom)
- Docker (with Docker Compose v2)

### Run locally

1. **Configure environment.** From the repo root:

   ```bash
   cp .env.example .env
   ```

   The defaults work as-is for local development.

2. **Start PostgreSQL 16** (port `5432`, data persisted in the `wassel-pgdata` volume):

   ```bash
   docker compose up -d
   ```

   Wait until `docker compose ps` shows the container as `healthy`.

3. **Start the backend** (port `8080`) in a new terminal. Export the variables from `.env` first if you changed any defaults (the `local` profile falls back to the same defaults otherwise):

   ```bash
   cd backend
   ./mvnw spring-boot:run -Dspring-boot.run.profiles=local
   ```

   On Windows use `mvnw.cmd` instead of `./mvnw`.

4. **Start the frontend** (port `3000`) in another terminal:

   ```bash
   cd frontend
   echo "NEXT_PUBLIC_API_BASE_URL=http://localhost:8080" > .env.local
   npm install
   npm run dev
   ```

5. **Open the app** at <http://localhost:3000>. The backend API is at <http://localhost:8080>.

| Service    | URL / Port              |
| ---------- | ----------------------- |
| PostgreSQL | `localhost:5432`        |
| Backend    | `http://localhost:8080` |
| Frontend   | `http://localhost:3000` |

Locally no email is sent. Login codes, invite emails and password-reset links are printed in the
backend console (look for `Email to`), so copy them from there. Staging sends real email; see
[Email on staging](#email-on-staging).

To stop the database: `docker compose down` (add `-v` to also delete its data).

## Staging Environment

Staging runs the built backend jar and built frontend server in containers — the same
artifacts a real deployment would run — instead of the dev servers used above. It's a
separate stack (own database, own containers) from local dev, used for Sprint Review
demos and pre-release verification.

1. **Configure environment.** From the repo root:

   ```bash
   cp .env.staging.example .env.staging
   ```

   Then edit `.env.staging` and set real, generated values for `DB_PASSWORD` and
   `JWT_SECRET` — don't reuse the local-dev defaults — and the mail account (see
   [Email on staging](#email-on-staging)). Compose will not start the backend without
   `MAIL_USERNAME` and `MAIL_PASSWORD`, nor without `ORS_API_KEY`, a free key from
   [openrouteservice.org](https://openrouteservice.org) that gives routes real road travel times.

2. **Build and start the full stack** (Postgres, backend, frontend):

   ```bash
   docker compose -f docker-compose.staging.yml --env-file .env.staging up -d --build
   ```

   Wait until `docker compose -f docker-compose.staging.yml ps` shows `postgres` as
   `healthy`.

3. **Open the app** at <http://localhost:3000>. The backend API is at
   <http://localhost:8080>.

To stop the stack: `docker compose -f docker-compose.staging.yml down` (add `-v` to
also delete the staging database's data). Rebuild after code changes with the same
`up -d --build` command.

### Email through Brevo (hosts that block SMTP)

Some hosts block outbound SMTP, so Gmail can't be used there: Railway allows it only on its Pro plan. For those, the
backend can send through [Brevo](https://www.brevo.com)'s HTTPS API instead. It is chosen by a setting, and the
default stays SMTP, so local and staging are unchanged.

| Variable | Value |
| -------- | ----- |
| `MAIL_PROVIDER` | `brevo` (the default is `smtp`) |
| `BREVO_API_KEY` | a Brevo API key (secret; create one under SMTP & API in your Brevo account) |
| `BREVO_SENDER_EMAIL` | the sender address, which must be verified in Brevo (Senders, Domains & Dedicated IPs); Brevo refuses any other |
| `BREVO_SENDER_NAME` (optional) | the name recipients see, default `Wassel` |

With `brevo`, `MAIL_USERNAME` and `MAIL_PASSWORD` are not used. Missing the key or the sender stops the backend at
startup. Never put the key in git, in a chat or in a screenshot; set it only where the backend runs (Railway's
Variables tab). If a key was ever pasted somewhere shared, delete it in Brevo and create a new one.

### Notification email (parents' inbox entries)

Each entry in a parent's inbox (picked up, dropped off, not at the stop, late) can also be emailed to the parent. It is
**off by default** and uses the mail provider above, so there is no new secret. Rules, wording and the monitoring
response are in `docs/contracts/notification-delivery.md`.

| Variable | Value |
| -------- | ----- |
| `NOTIFICATION_EMAIL_ENABLED` | `true` to turn it on (default `false`) |
| `NOTIFICATION_EMAIL_DAILY_CAP` | the most emails a day, default `150` |

- **It shares the provider's daily limit with sign-in codes.** When the limit runs out every sign-in fails, so read the real
  daily limit off the Brevo account (the free plan is thought to be 300 a day, not checked) and keep
  `NOTIFICATION_EMAIL_DAILY_CAP + AUTH_EMAIL_DAILY_CAP` under it with a margin (see the next section; the defaults are 150 + 120).
- **Turn it on only where every parent address is real.** Fake addresses bounce, and a high bounce rate can get the
  provider account suspended. The demo accounts use `DEMO_EMAIL_BASE`, so point that at a real mailbox first.
- **Rollback** is `NOTIFICATION_EMAIL_ENABLED=false` and a restart. The `notification_deliveries` table (migration V16)
  stays and is harmless.
- **Check how it is going** (administrator session, counts only, no addresses or names):
  `curl -b cookies.txt "$BACKEND/api/admin/notification-deliveries/summary?date=2026-11-16"`

### Authentication email (sign-in codes, resets, invites)

Sign-in codes, resends, password-reset links and invites have their own daily cap, counted in the `auth_emails` table
(migration V18), so a flood of them cannot use up the provider's quota. Rules, answers and what a refused request sees are
in `docs/contracts/auth-email.md`.

| Variable | Value |
| -------- | ----- |
| `AUTH_EMAIL_DAILY_CAP` | the most authentication emails a day, default `120` |
| `AUTH_EMAIL_RESET_DAILY_CAP` | of those, the most reset links, default `30` (at most the daily cap) |
| `AUTH_EMAIL_PER_ACCOUNT_DAILY_CAP` | the most sign-in codes and resends, or the most reset links, for one account a day, default `10` |

- **The sum rule:** `NOTIFICATION_EMAIL_DAILY_CAP + AUTH_EMAIL_DAILY_CAP` must stay under the provider's daily limit, with a
  margin for invites, which are never refused. The defaults add up to 270 against a limit assumed, not confirmed, to be 300.
  Raise the caps only together with the provider's plan.
- Over the cap a sign-in or resend answers `503` with `Retry-After` (seconds to midnight in Beirut), and forgot-password
  still answers `204` and sends nothing. A value of 0 or a reset cap above the daily cap stops the backend at startup.

### Email on staging

Staging sends real email (login codes, set-password and reset links) through Gmail. Nothing is
printed in the logs.

- **Get an app password.** Use a Gmail account with 2-Step Verification turned on, then create an
  app password at <https://myaccount.google.com/apppasswords> (not the account's normal password).
  Put the address in `MAIL_USERNAME` and the password in `MAIL_PASSWORD` in `.env.staging`, as one
  run of 16 letters with no spaces. Keep values to letters and digits: a `$`, space or quote in a
  `.env.staging` value is misread. Never paste the password into chat or commit it; `.env.staging` is
  gitignored.
- **Every account you test with needs an inbox you can open,** because its login code goes there:
  the admin you seed (`ADMIN_EMAIL`), and every driver, parent and head of transportation you
  invite. Gmail ignores dots and `+tags`, so `you+driver@gmail.com` and `you+parent@gmail.com` all
  reach `you@gmail.com`.
- **If you only need codes while developing,** skip staging and run the `local` profile as above:
  no setup, and the codes are in the console.
- **A failed send** (wrong password, Gmail unreachable) answers a generic `500` and leaves nothing
  behind, so just try again. The cause is an `ERROR` line in the backend logs.
- **Limits.** Gmail allows about 500 emails a day, which is enough for this project and not for real
  users; moving to another provider only changes these settings. Each login takes a second or so
  longer than before because the email is sent during the request.

## One site for the app and its API

The sign-in cookies are `HttpOnly` and `SameSite=Strict`, so the browser only sends them when the app and
the API are on the same site. A frontend on one domain and a backend on another would silently fail to sign
anyone in. So a deployment serves one origin: the frontend proxies every `/api/*` request to the backend
(a Next.js rewrite in `frontend/next.config.ts`), and the browser never talks to the backend directly.

Settings, all on the frontend build unless noted (they are read when it is built, not when it runs):

| Setting | Value | Why |
| ------- | ----- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | empty | Switches the app to relative `/api/...` URLs. Not set means `http://localhost:8080`, which is what local development uses. |
| `BACKEND_URL` | the backend's address, for example `https://wassel-api.example.com` | Where the app forwards `/api/*`. The build fails if the line above is empty and this is not set. |
| `CORS_ALLOWED_ORIGINS` (backend) | the address people open the app at, for example `https://wassel.example.com` | The proxy passes the browser's `Origin` header on, so the backend still checks it: anything not listed gets a 403 on every POST, PUT and DELETE (sign-in included). |
| `FRONTEND_BASE_URL` (backend) | the same address | Invite and reset links point at it. |
| `JWT_COOKIE_SECURE` (backend) | `true` | The deployed site is HTTPS. |

On Vercel, set `NEXT_PUBLIC_API_BASE_URL` (empty) and `BACKEND_URL` as environment variables for the build. The staging
stack does the same through `docker-compose.staging.yml`: its default is empty with `BACKEND_URL=http://backend:8080`,
so staging behaves like a deployment. To call the backend directly instead, put its URL in
`NEXT_PUBLIC_API_BASE_URL` and rebuild the frontend.

Local development is unchanged: leave `NEXT_PUBLIC_API_BASE_URL` unset (or `http://localhost:8080`), and the backend's
default `CORS_ALLOWED_ORIGINS=http://localhost:3000` keeps working.

## Demo data

A new database only has the seeded admin. To show the app with believable data, turn the demo seeder
on: it fills the school with a head of transportation, a parent, 3 vehicles, 3 drivers (each on a
vehicle), 10 students with addresses and map pins around Beirut (two of them are the parent's
children), and school times of 08:00 arrival and 14:30 dismissal.

- **Turn it on** with `DEMO_DATA_ENABLED=true` (off by default) and start the backend. Locally:

  ```bash
  cd backend
  DEMO_DATA_ENABLED=true ./mvnw spring-boot:run -Dspring-boot.run.profiles=local
  ```

  On staging, put `DEMO_DATA_ENABLED=true`, a `DEMO_PASSWORD` (10+ characters) and a `DEMO_EMAIL_BASE`
  in `.env.staging`, then restart the backend.
- **Safe to repeat.** Running it again adds nothing twice; anything missing is filled in, and school
  times you already set are kept.
- **Never on real data.** If the database has any account other than the demo ones and the seeded
  admin, it does nothing and logs a warning. Set `DEMO_DATA_FORCE=true` to seed anyway.
- **The accounts.** Every account signs in with the demo password: `DEMO_PASSWORD`, which is
  `local-demo-password` when you run the `local` profile. The emails are the base address with a tag
  before the `@`. With the default base `demo@wassel.local`:

  | Account | Email |
  | ------- | ----- |
  | Head of transportation | `demo+head@wassel.local` |
  | Parent (two children) | `demo+parent@wassel.local` |
  | Drivers | `demo+driver-karim@wassel.local`, `demo+driver-nadia@wassel.local`, `demo+driver-rami@wassel.local` |

  Sign-in emails a code. Locally it is printed in the backend console (look for `Email to`). On
  staging it is really emailed, so set `DEMO_EMAIL_BASE` to a mailbox you can open that supports `+tags`
  (Gmail does, for example `you@gmail.com` makes `you+head@gmail.com`), and every demo account's code
  arrives there. The admin account is the one from `ADMIN_EMAIL` as before.

## Hosted backend (Railway)

The backend and its PostgreSQL database run on [Railway](https://railway.com), in one project with two services.

- **URL:** https://wassel-production-a0724bec.up.railway.app (for example `GET /api/auth/me` answers `401` when signed out).
- **How it deploys:** the Railway service builds `backend/Dockerfile` (root directory `/backend`) from the connected branch on every push to it. It follows `develop` while Sprint 2 is in progress and switches to `main` at the release, because `main` is still the Sprint 1 code. Change the branch under the service's Settings, "Branch connected to production".
- **Never edit a migration that has reached `develop`.** Every migration merged to `develop` is applied to the hosted database for good, and Flyway checks each one's checksum at startup. Editing or renumbering one that already ran there (say, amending `V12__x.sql`) makes the service crash-loop on every deploy; add a new `V<n>` file instead. Before switching the branch to `main` at the release, decide what happens to the database: either reset it, or switch only once `main` has caught up with `develop`, because older code must not run against a newer schema.
- **Profile:** the hosted backend deliberately runs the default Spring profile (`SPRING_PROFILES_ACTIVE` is not set), while the local staging stack runs `staging`. `application-staging.yml` is empty today, so nothing differs. If staging-only settings are ever added there, copy any the hosted backend also needs into Railway variables.
- **Health check:** the backend answers `GET` (and `HEAD`) `/actuator/health` without a sign-in: 200 with `"status":"UP"` in the body, or 503 `DOWN` if the database is lost. Set it as the service's healthcheck under Settings, "Healthcheck Path" (`/actuator/health`), so Railway only switches to a new deployment once it is healthy and restarts one that is not. An external monitor checks it every 5 minutes, see [Uptime monitoring](#uptime-monitoring). It says nothing else (no versions, no database name).
- **Logs:** see [Logs, hosted (Railway)](#hosted-railway). The Grafana setup under [Logs](#logs) only covers the local staging stack, so look in Railway first when something fails on the hosted backend.
- **Outbound email needs Railway's Pro plan.** Every sign-in emails a code through Gmail SMTP, and Railway only allows outbound SMTP on the Pro plan and above (see [Railway's networking docs](https://docs.railway.com/networking/outbound-networking)). On the Free, Trial or Hobby plans the connection times out after 5 seconds and sign-in, including the admin's, answers 500 and stays unusable. The `401` from `/api/auth/me` does not send email, so it can't show this problem; only a real sign-in does. After upgrading, redeploy the service so SMTP opens.
- **Database:** a Railway PostgreSQL service in the same project. The backend reads it through variable references, so no database password is stored in git or typed anywhere. Flyway builds the schema on the first start.
- **Settings live on Railway, never in git** (service "Wassel", Variables tab):

| Variable | Value |
| -------- | ----- |
| `DB_URL` | `jdbc:postgresql://${{Postgres.PGHOST}}:${{Postgres.PGPORT}}/${{Postgres.PGDATABASE}}` |
| `DB_USERNAME` | `${{Postgres.PGUSER}}` |
| `DB_PASSWORD` | `${{Postgres.PGPASSWORD}}` |
| `SERVER_PORT` | `8080`, and it must equal the target port of the service's public domain (Settings, Networking). Spring Boot reads it natively. If the two differ the public URL answers 502 |
| `JWT_SECRET` | a long random string, at least 32 characters (secret) |
| `JWT_COOKIE_SECURE` | `true` (the default, shown for clarity) |
| `JWT_EXPIRATION` | `1h` |
| `LOCKOUT_MAX_FAILURES`, `LOCKOUT_DURATION` (optional) | account lockout: this many wrong passwords in a row lock the account for this long (defaults `5` and `15m`) |
| `RATE_LIMIT_TRUSTED_PROXY_HOPS` | how many proxies in front of the backend each append to `X-Forwarded-For`; **leave at `0` until you have confirmed the number** with [Rate limit](#rate-limit-on-the-sign-in-endpoints). With `0`, everyone behind Railway shares one address and one bucket |
| `RATE_LIMIT_ENABLED`, `RATE_LIMIT_WINDOW`, `RATE_LIMIT_LOGIN`, `RATE_LIMIT_2FA_VERIFY`, `RATE_LIMIT_2FA_RESEND`, `RATE_LIMIT_LOGOUT`, `RATE_LIMIT_FORGOT_PASSWORD`, `RATE_LIMIT_SET_PASSWORD` (optional) | the per-address limit on the six public sign-in endpoints: requests per window per address per endpoint (defaults `false`, `1m`, `30`, `60`, `20`, `60`, `10`, `30`; **the limit is off until `RATE_LIMIT_ENABLED=true`**, set it only after confirming `RATE_LIMIT_TRUSTED_PROXY_HOPS`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | the first admin, created on the first start; the email must be an inbox you can open because the sign-in code is emailed there (the password is secret, 10+ characters) |
| `MAIL_USERNAME`, `MAIL_PASSWORD` | the Gmail address that sends the codes and its app password (secret); see [Email on staging](#email-on-staging) |
| `SCHOOL_LATITUDE`, `SCHOOL_LONGITUDE` | where every route ends (`33.896`, `35.484`) |
| `CORS_ALLOWED_ORIGINS`, `FRONTEND_BASE_URL` | both `https://wassel-sooty.vercel.app`, with no trailing slash (`https`, not `http`: the backend compares the scheme and host of the origin, so a different one gives a 403 on every POST, sign-in included). See [One site for the app and its API](#one-site-for-the-app-and-its-api) |
| `ORS_API_KEY` | OpenRouteService key for road times (secret). Required, as in `docker-compose.staging.yml`: without it the hosted demo quietly shows straight-line times |
| `DEMO_DATA_ENABLED`, `DEMO_PASSWORD`, `DEMO_EMAIL_BASE` (optional) | the demo school, see [Demo data](#demo-data) |

Changing a variable redeploys the service. Changing `ADMIN_EMAIL` or `ADMIN_PASSWORD` later does not change an admin that already exists.

### Rate limit on the sign-in endpoints

The six public endpoints (`login`, `2fa/verify`, `2fa/resend`, `logout`, `forgot-password`, `password`) answer `429` with a `Retry-After` header once one address has sent more than its limit in a window (SCRUM-288); the screens say "Too many attempts. Try again in N seconds." This is per **address**; the lockout of one account after wrong passwords is a separate rule.

- **It is off by default.** Set `RATE_LIMIT_ENABLED=true` on a host only once its `RATE_LIMIT_TRUSTED_PROXY_HOPS` is confirmed (next two points). With the hop count at `0` behind Railway, one script sending 31 sign-ins a minute would block every sign-in for the school.
- **It is in memory.** The counters reset on every redeploy or restart, and they are not shared, so it assumes **one** backend instance. A second Railway replica would double every limit.
- **Which address is it?** Behind Railway (and Vercel's proxy in front of it) the connection the backend sees is a proxy, not the visitor. With `RATE_LIMIT_TRUSTED_PROXY_HOPS=0` the header `X-Forwarded-For` is ignored, so **everyone shares one bucket**: safe against forged headers, but one noisy visitor could use up the whole school's allowance. With `N`, the visitor is the Nth entry **from the right** of `X-Forwarded-For` (each trusted proxy appends the address it was called from; anything to the left is written by the visitor and ignored). A header with fewer entries than `N` falls back to the connection's own address. IPv6 visitors count by their /64.
- **Confirm the number before setting it (do this once per host).** Set `RATE_LIMIT_LOGIN=1` temporarily on a staging copy (or on Railway for a minute), send two sign-ins from your phone on mobile data and from your laptop, then read the Railway logs: the second request logs `Rate limit reached on /api/auth/login by <address> (connection <proxy>, X-Forwarded-For [<entries>])`. If `X-Forwarded-For` lists your real address as the **last** entry, use `1`; if the last entry is a proxy's address and yours is second to last, use `2`; and so on. Then send a request that includes a forged `X-Forwarded-For: 1.2.3.4` header directly to the Railway address and confirm the logged address is still yours, not `1.2.3.4`. Put the limits back to their defaults afterwards. This has **not** been done against the live Railway and Vercel hosts yet.
- **Known limit:** the backend's public Railway address can be called without going through Vercel. Whoever does that writes the start of `X-Forwarded-For` themselves, so with `N` larger than the proxies on that path they can pick their own bucket. The per-account lockout and the 2FA attempt limit still apply to them.
- The tests, the browser tests and the load test (`loadtest/docker-compose.yml`, `RATE_LIMIT_ENABLED`) run with the limit **off**, because every virtual user signs in from one address. Size the limits with the load test before a real morning (SCRUM-S5-G).

## Hosted frontend (Vercel)

The frontend runs on [Vercel](https://vercel.com).

- **URL:** https://wassel-sooty.vercel.app (the landing page and `/login`).
- **How it deploys:** the Vercel project `wassel` is connected to this repo with the root directory `frontend`. Every push to the production branch creates a production deployment, and every other branch and pull request gets a preview deployment. The production branch is `develop` while Sprint 2 is in progress and switches to `main` at the release, because `main` is still the Sprint 1 code. Change it under Project Settings, Environments, Production, "Branch Tracking".
- **Settings live in Vercel, never in git** (Project Settings, Environment Variables, for Production and Preview). They are read when the app is built, so changing one needs a redeploy:

| Variable | Value |
| -------- | ----- |
| `NEXT_PUBLIC_API_BASE_URL` | empty (set, not missing), so the browser calls the app's own origin. If it were stored as unset, the app would fall back to `http://localhost:8080` and every API call from the browser would fail while `/` and `/login` still answer 200 |
| `BACKEND_URL` | the hosted backend, https://wassel-production-a0724bec.up.railway.app (see [Hosted backend (Railway)](#hosted-backend-railway)) |

- **Both halves must know each other's address.** On Railway, `CORS_ALLOWED_ORIGINS=https://wassel-sooty.vercel.app` and `FRONTEND_BASE_URL=https://wassel-sooty.vercel.app` (`https`, no trailing slash). The backend compares origins exactly, so a trailing `/` or `http://` makes every POST, sign-in included, fail with a 403. If the Vercel address ever changes (a custom domain, say), update both there; see [One site for the app and its API](#one-site-for-the-app-and-its-api).
- **Check a new build reaches the backend through the proxy.** Open https://wassel-sooty.vercel.app/login with the browser's DevTools, Network tab, try a sign-in, and confirm the request goes to `wassel-sooty.vercel.app/api/auth/login` and not to `localhost:8080`.
- Preview deployments get their own address, which the backend does not allow, so sign-in only works on the production URL.

## Smoke test after a deploy

Run this after every deploy (SCRUM-217). It signs in as each of the four roles on the deployed site, for real (password, then the emailed code), and checks what a broken deploy would break. It needs only Node 18+, no `npm install`:

```bash
SMOKE_PASSWORD='the demo password' SMOKE_ADMIN_EMAIL=... SMOKE_ADMIN_PASSWORD='the admin password' SMOKE_HEAD_EMAIL=you+head@gmail.com SMOKE_DRIVER_EMAIL=you+driver-karim@gmail.com SMOKE_PARENT_EMAIL=you+parent@gmail.com node scripts/smoke-test.mjs
```

Use accounts whose inbox you can open: the demo accounts on a `DEMO_EMAIL_BASE` you own (see [Demo data](#demo-data)) and the `ADMIN_EMAIL` admin. For each role the script asks for the code that was just emailed; type it in. `SMOKE_<ROLE>_PASSWORD` overrides `SMOKE_PASSWORD` for one role, and `SMOKE_BASE_URL` points it at another deploy (default `https://wassel-sooty.vercel.app`). Only correct passwords are sent, so a run never counts towards the account lockout.

What it checks:

| Check | Why |
| ----- | --- |
| `http://` redirects to `https://`; `/login` loads; the API answers through the site (401 when signed out) | the frontend is up and its `/api` proxy reaches the backend |
| Each role: the password step answers 204 and the code step 200 with that role | sign-in with 2FA works end to end, email included |
| `wassel_2fa` and `wassel_token` are `Secure`, `HttpOnly` and `SameSite=Strict` | the cookie flags the security model relies on |
| The session works (`/api/auth/me`), the role's area page loads, and its own data loads: the head of transportation's routes (the count is printed), the driver's runs for today, the parent's children | each role reaches real data on the real backend |
| Another role's data answers 403 | the backend keeps the areas apart, not only the screens |
| Signing out answers 204 and clears the session cookie | sign-out is clean |

Exit code `0` means every check passed for all four roles, `1` that a check failed, `2` that nothing failed but a role was skipped (its email was not set), which is not a pass.

The redirect from `/login` to each role's own area happens in the browser, so check it by hand once per deploy: sign in as each role at <https://wassel-sooty.vercel.app/login> and confirm you land on `/admin`, `/head-of-transport`, `/driver` or `/parent`, that another role's area sends you back to your own, and that "Sign out" returns you to `/login`.

## Uptime monitoring

An external monitor (SCRUM-291) checks the live site from outside, so we hear about an outage before a school does.

- **Tool:** [UptimeRobot](https://uptimerobot.com), free plan, at its finest interval (every 5 minutes; plan limits as of November 2026). Two HTTP(s) checks. They look at the HTTP status only, not at the page content, so a deploy that serves a broken page with a 200 would not alert:

| Check | URL | Down when |
| ----- | --- | --------- |
| Backend | https://wassel-production-a0724bec.up.railway.app/actuator/health | no answer within 30 seconds, or an error status (the health check answers 503 if the database is lost) |
| Frontend | https://wassel-sooty.vercel.app | no answer within 30 seconds, or an error status |

- **Alerts:** the free plan cannot email the whole team, so each alert goes to two places: an email to the UptimeRobot account owner (Mohamad), and a team Discord channel through a webhook, which every teammate can see. Both get the up, down, SSL and domain-expiry alerts. The webhook URL is a secret and is not stored in git. The monitors, the webhook and the status page all live in that one account, so to get access, or to replace the webhook (make a new one in Discord and paste it into the monitor's alert contacts), ask Mohamad.
- **A planned deploy counts as downtime.** We do not pause the monitors for a deploy, so any minutes the site is unreachable while it deploys show on the record like any other outage.
- **Status page:** [stats.uptimerobot.com/0oDCmNKnPa](https://stats.uptimerobot.com/0oDCmNKnPa) (public, shows both checks and their uptime).

## Logs

Every request has an ID (SCRUM-305). The backend answers with it in the `X-Request-Id` header, puts it on every log line written for that request, and writes one INFO line per request when it is done. To find what happened to one request, take the ID from the response header and search for it.

- **The ID:** send your own `X-Request-Id` (8 to 64 characters: letters, digits, `.`, `_`, `-`) and it is kept, for example `curl -i -H "X-Request-Id: demo-signin-$(date +%H%M%S)" ...`. Anything else (missing, too short or long, with a space or a line break, sent twice) is replaced by a new UUID. A kept ID is the client's word: it is **not unique**, so send a fresh one each time (a repeated ID returns the lines of every request that used it), and treat an ID you did not generate as untrusted. A request that Tomcat itself rejects before the app runs (a header over its size limit, a raw line break in a header) has no ID and no line. The browser can read the header from the app (same site) and, in local development, across origins.
- **Log fields** (JSON, ECS, so they are nested): `http.request.id`, `http.response.status_code` (on the request line), `user.id` and `user.roles` (only when signed in: an id and a role, never an email), `log.level`, `log.logger`, `message`.
- **The request line:** `<METHOD> <path> <status> <ms>ms`, for example `POST /api/auth/login 401 23ms`. It never holds the query string, a header, a cookie or a body; the path is written as the client sent it, so a mistyped URL that contains an email would appear. `/actuator/health` and the rest of `/actuator` have an ID but no line (the uptime monitor calls it all day).
- **Severity:** **ERROR** is an unexpected failure, with a stack trace. **WARN** is a request the client got wrong (validation, conflicts, not found, forbidden, a wrong password), logged without a stack trace. An exception that escapes every handler (for example the database is down while the session is read) is logged at ERROR with the ID, and Tomcat then writes its own ERROR for it **without** the ID: find it by time, next to the INFO `500` line.

### Hosted (Railway)

Production logs live in Railway only. Open the service, then Deployments (or Observability), then the logs. Railway's docs: https://docs.railway.com/observability/logs.

- Search one request: `@http.request.id:<id>`. It finds the request line and any WARN or ERROR written for it. Railway reads the nested JSON fields as dotted names; this was checked against the live production logs with the fields they already have (`@service.name:wassel-backend` and `@log.level:INFO` match, a wrong value matches nothing). `http.request.id` only exists after this change is deployed, so **confirm that exact search once after the redeploy**.
- Errors: `@log.level:ERROR` (or `@level:error`, Railway's own lower-case copy of the level). Rejected requests: `@log.level:WARN` (or `@level:warn`).
- Server errors by status: `@http.response.status_code:500`. One person's requests: `@user.id:<uuid>`.
- Railway has its own HTTP logs and its own `X-Railway-Request-Id`; they are separate from ours, so use the `X-Request-Id` the backend returns.
- Limits (from Railway's docs): at most 500 log lines per second per replica on every plan, extra lines are dropped. Retention: Free 3 days, Trial 7, Hobby 7, Pro 30, Enterprise up to 90. **Which plan the project is on is not readable from outside: check the Billing page** (the outbound email needs Pro, see above).
- Volume: a request line is about 480 bytes. Normal use (polling every 10 to 30 seconds) is far below the per-second limit; a load test can burst past it and lose lines, so do not rely on the logs to count a load test's requests.
- Loki and Grafana below are the local staging stack only; production logs live in Railway.

### Staging (Loki and Grafana)

The staging stack collects every container's logs into one place (Loki), searchable in Grafana.

- **Grafana:** http://localhost:3001. Log in as `admin` with `GRAFANA_ADMIN_PASSWORD` from `.env.staging`. Open **Explore**, pick the **Loki** data source, and query.
- **Example queries:**
  - All backend logs: `{service="backend"}`
  - Errors only: `{service="backend"} | json | log_level="ERROR"`
  - Rejected requests: `{service="backend"} | json | log_level="WARN"`
  - One request: `{service="backend"} | json | http_request_id="<id>"`
- Logs are kept for 14 days. Config lives in `ops/` (`loki`, `promtail`, `grafana`).

## Continuous Integration

`.github/workflows/ci.yml` runs on every push and on every pull request into `develop`
or `main`:

| Check            | What it runs                                                                      |
| ---------------- | --------------------------------------------------------------------------------- |
| `backend-build`  | `mvn -B verify` in `/backend` (compile + tests + package), uploads `backend-coverage` |
| `frontend-build` | `npm ci`, `npm audit --audit-level=high`, `npm run lint`, `npm run test:coverage`, `npm run build` in `/frontend`, uploads `frontend-coverage` |

Both jobs upload a coverage report as a build artifact (open the run on GitHub, **Artifacts** at the bottom, download
and open `index.html`), and print their line-coverage number in the run's Summary page. Each job fails below a floor
(backend 94.7%, front end 86.6%) that is never lowered; see `docs/quality/`.

**Dependency scanning (SCRUM-253).** `frontend-build` fails on a high or critical known vulnerability in any npm
package (`npm audit --audit-level=high`, dev packages included), so a newly published advisory can turn an
unrelated PR red; the fix is to update the package, not to remove the step. `.github/dependabot.yml` opens weekly
update PRs for Maven (`/backend`), npm (`/frontend`) and GitHub Actions. Dependabot **alerts** (which also cover the
backend's Maven libraries) are a repository setting that an admin turns on under Settings, Advanced Security.
`next` is pinned to an exact version and `package.json` overrides the `postcss` that `next` bundles, because the
bundled one has known high findings; drop the override once a `next` release ships a fixed one.

The same checks can be run locally before pushing:

```bash
cd backend && ./mvnw verify
cd frontend && npm ci && npm run lint && npm run build
```

### Blocking merges on failure

A workflow can only report a result; blocking the merge is a repository setting. In
GitHub, go to **Settings → Branches → Add branch ruleset** (or a classic branch
protection rule) for `main` and `develop`, and enable:

- **Require a pull request before merging**
- **Require status checks to pass before merging**, adding both `backend-build` and
  `frontend-build` (they only appear in the search box after the workflow has run once)
- **Require branches to be up to date before merging** (recommended)

With that in place, a failing or still-running check disables the merge button.
