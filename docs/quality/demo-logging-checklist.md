# Logging and monitoring demo checklist (SCRUM-305)

The script for the final presentation's "logging and monitoring" part. Four things, in this order: a request ID found in the production logs, the same search in Grafana, the uptime status page, and the admin metrics. Each step says what to run, what you should see, which backup screenshot to show if it does not work, and what to do if it fails. How the ID, the log fields and the Railway searches work is in the README, section [Logs](../../README.md#logs).

## Before the demo

- [ ] The backend is deployed from the merged commit and healthy: `curl -i https://wassel-production-a0724bec.up.railway.app/actuator/health` answers 200 `UP`.
- [ ] You can sign in to Railway (the project's logs are only there).
- [ ] **Once after the redeploy, before rehearsing:** in Railway, search `@http.request.id:` with an ID from a real request (step 1). The README explains why this one search is not yet proven on Railway.
- [ ] The UptimeRobot status page opens without a login: https://stats.uptimerobot.com/0oDCmNKnPa (the account belongs to Mohamad).
- [ ] You can read the admin mailbox (the sign-in code is emailed there), or you are already signed in as admin in the browser before the demo.
- [ ] For step 2, the staging stack is running and Grafana opens at http://localhost:3001. It needs a `.env.staging` (copy `.env.staging.example`, fill in `ORS_API_KEY`, the `MAIL_*` values and the passwords), then `docker compose -f docker-compose.staging.yml --env-file .env.staging up -d --build` (the README's "Staging" section has the details); the staging backend is http://localhost:8080.
- [ ] The backup screenshots are in `docs/quality/demo-screenshots/` (listed at the bottom).

## 1. A failed sign-in in the production logs

Use a **new ID every time** (a client-sent ID is not unique: rehearsing with `demo-signin-0001` and then demoing with it would show four lines instead of two). Run:

```bash
ID="demo-signin-$(date +%H%M%S)"; echo "$ID"
curl -i -X POST https://wassel-production-a0724bec.up.railway.app/api/auth/login \
  -H 'Content-Type: application/json' -H "X-Request-Id: $ID" \
  -d '{"email":"nobody@example.test","password":"wrong"}'
```

Expect: `HTTP/2 401` and a header `x-request-id` with the same ID.

In Railway, open the backend service's logs and search `@http.request.id:<the ID>`. Expect two lines: a WARN `Request rejected: InvalidCredentialsException` and an INFO `POST /api/auth/login 401 <n>ms`, both with the same ID, and no email, password or code in either.

Show the lines are there without personal data. Mention the other searches: `@log.level:ERROR`, `@http.response.status_code:500`.

If it fails: if Railway's edge replaced the ID, use the `x-request-id` the response returned. If the search finds nothing, search `@log.level:WARN` and read the ID off the newest line. Backup: the local-run screenshot `2026-12-01-local-signin-401-request-id.jpg` and the production screenshot added after the merge.

## 2. The same request in Grafana (staging)

Send the same `curl` to the staging backend (`http://localhost:8080/api/auth/login`, a fresh `$ID`). In Grafana, Explore, data source Loki, run `{service="backend"} | json | http_request_id="<the ID>"`. Expect the same two lines.

Say plainly: Grafana and Loki are the staging stack only; production logs are in Railway.

If it fails: skip this step and say so. Typical cause on Fedora (SELinux): Loki and Promtail exit with "config does not exist" because the `ops/` bind mounts are not labelled. Add `:z` to those two mounts in `docker-compose.staging.yml` for your run (do not commit it), or start the stack with `--security-opt label=disable`. Backup: `2026-12-01-grafana-request-id.jpg`.

## 3. Uptime monitoring

Open https://stats.uptimerobot.com/0oDCmNKnPa. Expect both checks (backend `/actuator/health`, frontend) with their uptime. Explain that a check every 5 minutes calls the health endpoint, which has an ID but is deliberately not logged, and that an alert goes to Mohamad's email and the team Discord channel.

If it fails: the page is public, so check the network. Backup: `2026-11-30-uptime-status-page.jpg`.

## 4. The admin metrics, signed in as admin

Sign in as admin in the app (https://wassel-sooty.vercel.app/login, then the emailed code) and open `/api/admin/metrics` (or call it from the admin screen). Expect the request counts, the failed sign-ins (including the one from step 1) and the p95 time. Back in Railway search `@http.request.id:<the id from the response header>` or `@user.roles:ADMIN`: the INFO line `GET /api/admin/metrics 200 <n>ms` carries `user.id` and `user.roles`, never the email.

If it fails: show the local run. Backups: `2026-11-30-admin-metrics.jpg` and, for the header being readable from a browser, `2026-11-30-browser-reads-request-id.jpg`.

## Backup screenshots (`docs/quality/demo-screenshots/`)

All taken from a local run of this branch (real PostgreSQL, the packaged jar), not from production. The sign-in and Grafana ones were retaken on 2026-12-01 after review changed the WARN line to the exception class only; the others are from 2026-11-30:

- `2026-12-01-local-signin-401-request-id.jpg`: step 1 locally. A composed text image, not a raw capture: the `curl -i` answer and the two log lines it produced, copied from the terminal into a page and captured.
- `2026-12-01-grafana-request-id.jpg`: step 2, the staging Grafana Explore search.
- `2026-11-30-uptime-status-page.jpg`: step 3, the public status page.
- `2026-11-30-admin-metrics.jpg`: step 4, `/api/admin/metrics` after a real admin sign-in.
- `2026-11-30-browser-reads-request-id.jpg`: a throwaway page on `localhost:3115`, a different origin from the backend (`localhost:8091`), reading `X-Request-Id` with `fetch`. It is not the app: it shows the header is exposed to browsers across origins.

The production screenshots are added after the merge and the Railway redeploy.
