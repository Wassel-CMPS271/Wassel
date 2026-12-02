# SCRUM-295 — defect handoff and monitoring review, 29 November 2026

Existing PR #183 remains **Draft**, on `test/SCRUM-295-independent-s5-checks`. The worktree was clean at `1cd3766d657f3315e5a451fd406c337d7234907b`; accepted develop is still `f29b72ec69b4c22389c7a3b9b2d77d06a426f757`. This continuation adds documentation and sanitized evidence only. Prior reports, genuine failures and all assertions are preserved. No teammate production code/branch, Jira status, formal review or merge state was changed.

## Confirmed metrics bug reported to Moustafa

Posted and read back [this defect report on merged PR #187](https://github.com/Wassel-CMPS271/Wassel/pull/187#issuecomment-7246906159), explicitly mentioning **@MoustafaHashem-tech**. The comment contains impact, source/test links, the actual failing CI result, reproduction prerequisites/command and the proposed owner fix. No duplicate Jira report was created; no fix was applied to the teammate's code.

`RequestMetricsFilter.shouldNotFilter()` still uses `path.startsWith("/actuator")`. The ordinary `/actuator-not-an-endpoint` must count as **1** completed request; actual delta is **0**. Its latency sample is omitted as well. Proposed boundary check: `/actuator` exactly or `/actuator/` prefix, plus the existing metrics-read exclusion, preserving normalized paths.

The [existing current-source job](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46143972930/job/140975852098) executed **17 criteria: 16 passed / 1 failed, zero errors/skips**. The only failure is `aLookalikePrefixIsNotAnActuatorEndpointAndMustBeCounted`. All four admin/access criteria and all five notification-delivery criteria pass. The [sanitized result/provenance](evidence/2026-11-28-current-metrics.json) is retained. Moustafa should add the boundary case to his suite, apply the production fix and rerun the independent criteria on that new source. A posted mention is not a claim that he has read or fixed it.

## PR #193 review

Reviewed the complete [PR #193](https://github.com/Wassel-CMPS271/Wassel/pull/193) at **09ad5c7cf2446a4760d8c7ee3ed363fe634a8994**. It targets `develop`, is not Draft, is mergeable and remains **unmerged**. Its only changed file is `README.md` (**18 additions, 3 deletions**): updates the Railway host and frontend proxy configuration example, adds the UptimeRobot section/status link, describes both HTTP(s) targets, five-minute cadence, email/Discord alerts and a no-pause policy for planned deploys. No production implementation, migration or test is changed. No webhook URL, recipient address, API credential or other secret was found in the complete diff.

Its actual check list has no failures or pending checks; the existing branch-ineligible Parent independent acceptance check is skipped. There are **no formal reviews or unresolved review threads** at the inspected head. Green application CI verifies the repository snapshot, not external monitor settings or alert delivery. This review did not submit an approval or convert/merge the PR.

The claimed five-minute cadence matches the provider's current [official free-plan interval](https://uptimerobot.com/pricing/). This confirms the plan limit; it does not establish the selected cadence on Mohamad's actual account.

### Bounded observations actually executed

Five single public GETs were made at approximately **00:42:46 Asia/Beirut on 29 November** (22:42:46 UTC on 28 November). Each returned **200**: status page, public monitor feed, public incident feed, backend health and frontend. No sign-in, load, alert, stop, restart or deployment was induced.

- [Public status page](https://stats.uptimerobot.com/0oDCmNKnPa): real HTTP(s) monitors **804836042** and **804836043**, named for `wassel-production-a0724bec.up.railway.app` and `wassel-sooty.vercel.app`, both report `success`.
- The monitor feed hides the exact target URLs (`url: null`) and supplies no selected cadence, timeout, contact configuration or receipt. Matching names and successful direct GETs do not prove the backend monitor's path is `/actuator/health`.
- Both monitors show creation **28 November at 04:29:40 / 04:30:30**, with unspecified creation timezone. Each has `lastDowntime: null`; the public incident feed contains **0 events**. Displayed 30/90-day ratios and an empty 30-day query do not prove 30/90 days were monitored. Do not interpret earlier grey/no-data days as measured uptime or downtime.
- [Backend health](https://wassel-production-a0724bec.up.railway.app/actuator/health) still answers `{"groups":["liveness","readiness"],"status":"UP"}`. This differs from the strict status-only body described in the README; no component/database details were observed. This is the existing contract/documentation discrepancy, not a new privacy leak introduced by the README-only PR. Owner clarification/correction remains needed; the original strict expectation was not relaxed.
- [Frontend](https://wassel-sooty.vercel.app) answers 200. An instantaneous successful page/health read is not a test of incident detection or alert delivery.

Raw public captures stay ignored. [Sanitized review evidence](evidence/2026-11-29-monitoring-review.json) records URLs, times, statuses, monitor identities, review/check state, the defect-comment receipt and explicit verification limits; it contains no contact secrets, cookies or raw authentication logs.

## Missing acceptance and owner actions

| Requirement | Verified now | Still required |
| --- | --- | --- |
| External `/actuator/health` and frontend checks | Two real monitor listings and both endpoints reachable | **Mohamad:** redacted active settings confirming the full backend health path, frontend URL, method/status rules and timeout. Public names alone cannot establish target configuration. |
| Finest free-plan interval | Official Free plan is five minutes; PR documents it | **Mohamad:** evidence that both selected monitor intervals are actually 300 seconds. |
| Alerts reach the team | PR describes owner email and team Discord | **Mohamad:** redacted active contact/channel assignments and genuine delivered down/up receipts. A channel description does not demonstrate delivery. Do not publish webhook URLs or recipient addresses. |
| README/status link | Link and updated host are correct in the inspected PR | Documentation remains unmerged; owner follows normal review/merge rules. No merge is performed by SCRUM-295. |
| Started when hosting settled / honest window | Provider creation date is 28 November | **Mohamad:** state the hosting-settled/start dates and actual measured window; supply any earlier independent record or explicitly acknowledge the shorter window. No retrospective uptime can be invented. |
| Planned deploy counts as downtime | No-pause policy is written | **Mohamad:** redacted maintenance/pause configuration and actual provider-counted downtime evidence; no incident is available in the public feed yet. |
| SCRUM-295 stop/alert/downtime/recovery test | Prior private backend restart evidence remains | **Mohamad, verified by Hashem:** monitored **disposable** targets, before/down/up observations, genuine team receipts and provider incident timestamps/duration. Stop only the owned test target long enough for the external provider to observe it, then restore and verify recovery. Do not interrupt the public Railway service or live school. |

Without provider-account evidence and a monitored disposable target, the remaining alert/outage acceptance cannot safely be completed here. Public pages cannot expose or substitute for private alert receipts. No new alert message, incident or downtime duration is claimed.

## Validation and verdict

Re-read the completed results on existing verification head **1cd3766**: normal push and PR CI, frontend/backend builds and existing browser workflows passed; verifier controls **93/93** passed; the separate metrics job correctly remains red on the one prefix defect. Those are existing executed checks, not newly rerun tests. This continuation requires only report/evidence consistency and `git diff --check`; no functional assertion was changed and no long load, native coverage-negative-control or gated pool run was repeated.

**PR #193:** the documentation change and public monitor listings are substantiated; **full monitoring acceptance sign-off remains incomplete** until the evidence above is supplied. No formal approval is submitted. **PR #183 stays Draft.** Other previously documented coverage policy/daily-reading, health-shape and agreed post-H load/quota/SLO blockers remain; see [28 November's report](2026-11-28-refresh.md). New automatic CI belongs to its actual pushed head and is not assumed green from older evidence.
