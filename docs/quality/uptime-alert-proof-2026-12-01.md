# Uptime alert proof (SCRUM-304)

On 1 December 2026 we stopped a throwaway copy of the backend, on purpose, and UptimeRobot sent a DOWN alert and then
an UP alert to both places the real monitors use: the account owner's email and the team Discord channel. The live
Railway service and the live site were not touched. The plan was to announce it
in the team Discord first; we have no record here that the notice was posted.

## Result

| Event | Beirut (UTC+2) | Source |
|---|---|---|
| Target stopped (the stop command had finished) | 07:48:23 | our log |
| First failing check (502) | 07:52:08 | our log; UptimeRobot shows 07:52:13 |
| Incident opened, "502 Bad Gateway" | 07:53:14 | UptimeRobot |
| DOWN sent to Discord / by email | 07:53:15 / 07:53:16 | UptimeRobot activity log |
| Target start command | 08:00:26 | our log |
| Target answering 200 again through the tunnel | 08:00:43 | our log |
| Incident resolved | 08:03:30 | UptimeRobot (our log: 200 at 08:03:31) |
| UP sent to Discord / by email | 08:03:32 / 08:03:33 | UptimeRobot activity log |

- **Detection delay: 4 min 51 s** from the stop to the incident, inside the expected 5 minutes plus the 30 s timeout.
  The first check came 3 min 45 s after the stop; UptimeRobot then confirmed from three more locations (about
  1 minute) before alerting.
- **Recovery delay: 2 min 47 s** from the target answering to the incident being resolved.
- **Counted downtime: 10 min 16 s. Real outage: about 12 min 20 s** (07:48:23 to 08:00:43). With 5-minute checks the
  provider counts from the confirmed failure to the first good check, so a counted figure is not the exact outage.

One outage, measured once: another one would have a different delay, depending on where in the 5 minutes it starts.

## What was used

| | |
|---|---|
| Target | the `loadtest/` stack (backend image of `develop` at `adab091`), with no accounts seeded |
| Exposure | a temporary Cloudflare quick tunnel (`cloudflare/cloudflared:2026.3.0`, official image) to a small proxy that passes `/actuator/health` only; the other paths tried answered 404 |
| Monitor | a temporary UptimeRobot HTTP monitor on that address, 5-minute interval, same email and Discord integration as the real monitors |
| Outage | only the throwaway backend was stopped; the tunnel and proxy kept running, so every check got a 502 |

## Evidence

In [`docs/testing/SCRUM-304/`](../testing/SCRUM-304), with every check UptimeRobot made of the target in
[`target-check-log.txt`](../testing/SCRUM-304/target-check-log.txt) (UTC):

| | DOWN | UP |
|---|---|---|
| Discord message | [09](../testing/SCRUM-304/09-down-discord.png) (7:53 AM) | [10](../testing/SCRUM-304/10-up-discord.png) (8:03 AM) |
| Email | [11](../testing/SCRUM-304/11-down-email.png) | [08](../testing/SCRUM-304/08-up-email.png) |
| Incident page | [02](../testing/SCRUM-304/02-down-incident-page.jpg) | [04](../testing/SCRUM-304/04-up-incident-resolved.jpg) |
| Activity log (what was sent, when) | [03](../testing/SCRUM-304/03-down-activity-log.jpg) | [05](../testing/SCRUM-304/05-up-activity-log.jpg) |
| Monitor page (counted downtime) | [01](../testing/SCRUM-304/01-down-monitor-page.jpg), [12](../testing/SCRUM-304/12-down-monitor-notified.png) (both contacts) | [06](../testing/SCRUM-304/06-up-monitor-page.jpg), [13](../testing/SCRUM-304/13-up-monitor-page.png), [07](../testing/SCRUM-304/07-both-incidents.jpg) (both incidents) |

The emails give their times in UTC, one second later than the dashboard. Their screenshots do not show when they were
received; the send times above are UptimeRobot's.

## What went differently

- **An early false incident, not part of the test:** 401 Unauthorized, 07:36:53, 5 min 5 s. The temporary monitor
  checked with `HEAD`, and the backend (built from `develop`) allows only `GET` on `/actuator/health`, so it answered
  401. The proxy was changed to answer `HEAD` by asking the backend with `GET`; `GET` answers were never changed. The
  monitor's totals (2 incidents, 15 min 21 s) include this one.
- **Open point:** on this free plan the dashboard marks "HTTP method" as a paid feature and shows `HEAD` selected on
  the temporary monitor. The real Backend monitor is Up, so either it uses another method or the hosted address answers
  `HEAD` differently from the image we ran. We did not check either (the live site was left alone).
- The temporary monitor was not attached to the public status page. In the dashboard the real Backend monitor also
  shows "Attached to no status page", although the README says the status page shows both checks. Not changed here.

## Clean-up

- Tunnel, proxy, throwaway stack, its image and the `cloudflared` image removed at 08:09 Beirut; the tunnel address
  stopped answering (530).
- The temporary monitor (804866500) was paused first, so stopping the target sent no alert, and was then deleted.
- The two real monitors were not edited; after the test both showed Up, 100%, 5-minute checks.
