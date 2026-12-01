# Uptime and reliability numbers (SCRUM-303)

The numbers we quote in the final presentation, with the window behind each one. Read on **1 December 2026**; times are
Beirut (UTC+2) unless they say UTC.

| Number | Value | Window | Status |
|---|---|---|---|
| Uptime, backend and frontend | 100.000% each, 0 incidents | 3 days 2 hours | read |
| Non-5xx answers on production | 100% (0 of 7 requests), p95 2,330 ms | **under 2 minutes**, too small to mean anything | read, see below |
| Notification success on production | `null`, nothing sent yet | same | read |
| Line coverage | backend 96.75%, front end 92.73% | `develop` at `9b473fe` | read |
| Load test | steady p95 8.8 ms, 0 of 37,240 requests failed | 10 minutes, local, 23 November | see the note on 30 November |
| Attack test | 87 of 87 checks passed | local, 25 November | repeated 30 November, same result |

## Uptime

Read from the public [status page](https://stats.uptimerobot.com/0oDCmNKnPa) at 08:37, and the same numbers in the
UptimeRobot dashboard at 08:36; still 100.000% at 09:04, after five more deploys. Both checks run every 5 minutes.

| | Backend (`/actuator/health`) | Frontend |
|---|---|---|
| Status | Operational | Operational |
| Last 24 hours / 7 days / 30 days / 90 days | 100.000% each | 100.000% each |
| Up for (dashboard) | 3 d 2 h 6 m | 3 d 2 h 6 m |
| Incidents, minutes down | 0, 0 | 0, 0 |
| Response time, last 2 days: average / max | 117 ms / 405 ms | 72 ms / 375 ms |

- **The window is about 3 days, not 30 or 90.** The frontend check started on 28 November 2026 at 06:30 (04:30 UTC, the
  status page's event); the backend check shows the same time up, so the same start. The grey bars in the screenshot
  are days with no data. The Railway project was created on 28 November too. "100% over 90 days" must not be quoted.
- **A planned deploy counts as downtime**: we never pause the monitors.
- **No incident and no deploy cost a counted minute.** GitHub lists 12 production deployments between the start of
  monitoring and 09:04 (28 November: 12:18, 12:20; 29 November: 19:57, 20:09 twice, 22:35; 30 November: 14:06, 14:06,
  14:07, 14:32; 1 December: 08:30, 08:36), and the last one was started four more times (08:40, 08:47, 08:54, 09:01).
  All succeeded except one of the two at 20:09, which has no final status and was followed by the next at once.
- With a check every 5 minutes, an outage shorter than that can be missed, so 0 minutes means none was **seen**.
- The outage test of SCRUM-304 used a separate temporary monitor, since deleted. It did not touch these two.

Screenshots: [status page](../testing/SCRUM-303/status-page-2026-12-01.png),
[backend](../testing/SCRUM-303/status-backend-2026-12-01.png),
[frontend](../testing/SCRUM-303/status-frontend-2026-12-01.png).

## Reliability: `GET /api/admin/metrics` on production

Read signed in as the admin on https://wassel-sooty.vercel.app on 1 December at 09:03
([screenshot](../testing/SCRUM-303/admin-metrics-2026-12-01.jpg)). Field meanings:
[`admin-metrics.md`](../contracts/admin-metrics.md).

| Field | First reading | Second reading (presentation day, Thursday 3 December 2026) |
|---|---|---|
| Read at | 2026-12-01 09:03 (07:03 UTC) | |
| `since` | 2026-12-01T07:01:55Z (09:01:55 Beirut) | |
| Window from `since` | about 1 min 35 s | |
| `requests.total` | 7 | |
| `requests.serverErrors` | 0 | |
| `requests.errorRate` | 0.0 | |
| Non-5xx answers = 1 - `errorRate` | 100% (7 of 7) | |
| `requests.tooManyRequests` (429, not failures) | 0 | |
| `requests.p95Millis` | 2330 (from `latencySample` 7) | |
| `signIns.failed` | 0 (`lockouts` 0) | |
| `notifications.successRate` | `null` (0 sent, 0 failed) | |

- **This window is too small to quote.** The counters are in memory and go back to zero on every restart; the backend had
  restarted at 09:01:55, so this is 7 requests in under two minutes. The endpoint says nothing about the time before.
- The p95 is in effect the slowest of 7 requests just after a start, probably one of the sign-in steps, which wait for
  the mail provider. The endpoint does not say which. It is not a steady-state figure.
- `successRate` is `null` because no notification email has been sent: not 100%.
- **Take the second reading late in the day, after real use and with no deploy in between**; every deploy starts again.

## Coverage

From the newest green CI run on `develop`, [46591794939](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46591794939)
(commit `9b473fe`), out of its coverage artifacts. The row is also in the [daily readings](README.md#daily-readings).

| | Line coverage | Floor |
|---|---|---|
| Backend | 96.75% (3,807 of 3,935 lines) | 94.7% |
| Front end | 92.73% (4,992 of 5,383 lines) | 86.6% |

## Load and attack tests (local throwaway stack, never production)

| Test | Headline | Report |
|---|---|---|
| Load, 23 November, run 3 (300 users, 10 minutes) | steady p95 8.8 ms, password step p95 876 ms (the mail stand-in takes 800), 0 × 5xx, 0 of 37,240 failed | [SCRUM-293](../testing/SCRUM-293/report.md) |
| Load again, 30 November, default settings | **failed**: `AUTH_EMAIL_DAILY_CAP` (120 a day, added by SCRUM-289 after run 3) let 120 of 300 users sign in; later sign-ins got 503 | raw output not in the repo |
| Load again, 30 November, that cap at 5000 | passed: steady p95 9.0 ms, 0 × 5xx, 0 of 37,372 failed | raw output not in the repo |
| Attack, rate limit on, 25 November | 87 pass, 0 fail (limit off, flood: 10 pass, 0 fail) | [SCRUM-294](../testing/SCRUM-294/report.md) |
| Attack again, 30 November | 87 / 0 and 10 / 0, same as before | raw output not in the repo |

## Honest reading against the 99% target

Every check so far succeeded, so the measured uptime is above 99%, but over about 74 hours only. In that window 99% would
have allowed about 44 minutes of downtime, and 3 quiet days with a 5-minute check cannot show what a month or a school
morning would. The other half of the plan's reliability has been read once, but over 7 requests and under two minutes: no 5xx, and
no notification email sent at all. **So we cannot claim 99% reliability today; we can say "100% uptime seen since
28 November (3 days), no server error in the little traffic counted so far".** Load and attack results are from a local machine and say nothing about Railway.
They also show one real limit: with the default sign-in email cap, the 121st sign-in email of the day is refused.

## Second reading (presentation day, Thursday 3 December 2026)

| Read at | Uptime backend | Uptime frontend | Incidents | Window since 28 November 06:30 | Note |
|---|---|---|---|---|---|
| 2026-12-01 08:37 | 100.000% | 100.000% | 0 | 3 d 2 h | first reading |
| _2026-12-03, to fill in_ | | | | | second reading |
