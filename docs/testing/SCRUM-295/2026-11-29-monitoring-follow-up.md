# SCRUM-295 — monitoring and metrics follow-up, 29 November 2026

## Source and scope

Continued existing Draft [PR #183](https://github.com/Wassel-CMPS271/Wassel/pull/183) from **c340397fde65463fd35a3f329dfa4fae8bf10754**. Latest accepted develop is still **f29b72ec69b4c22389c7a3b9b2d77d06a426f757**. Its frontend and backend production source match this verification branch; no additional develop merge is necessary. No teammate production code/branch, Jira status or acceptance assertion was changed. Previous reports and numeric artifacts remain intact.

## Monitoring — PR #193

[PR #193](https://github.com/Wassel-CMPS271/Wassel/pull/193) is still **open, non-Draft and unmerged**, targeting develop at **09ad5c7cf2446a4760d8c7ee3ed363fe634a8994**. The complete diff remains README-only: 18 additions, 3 deletions. It describes the two HTTP(s) targets, five-minute interval, owner-email/team-Discord alerts, public status link and no-pause deploy policy. All **18 executed checks pass**, with one unchanged branch-ineligible Parent acceptance skip. No formal reviews or review threads are present. Green application CI cannot verify an external account's configuration or delivery.

Five fresh single GETs at approximately **09:55:24 Asia/Beirut (07:55:24 UTC)** returned **200**: public status page, monitor feed, incident feed, backend health and frontend. These are read-only observations; no sign-in, load, outage, alert or deployment was induced.

- [The public page](https://stats.uptimerobot.com/0oDCmNKnPa) still lists monitors **804836042** and **804836043**, both HTTP(s) and `success`, created 28 November. `lastDowntime` remains null; the public incident feed has **0 events**. This does not prove alerts were configured or delivered, or that a 30/90-day window was observed.
- The feed still hides exact target URLs (`url: null`) and selected intervals, timeouts and contacts. Monitor names cannot prove the backend target includes `/actuator/health`. The previously checked free-plan limit is five minutes, but actual account selection remains unverified.
- [Public backend health](https://wassel-production-a0724bec.up.railway.app/actuator/health) returns `{"groups":["liveness","readiness"],"status":"UP"}`. No component/database details were observed. The strict status-only README/contract discrepancy remains; no expectation was relaxed.
- Jira SCRUM-291 has **no attachments** and only the existing independent-verification handoff comment; PR #193 has no new human evidence/comment. No delivered down/up receipt, private settings capture or monitored disposable target has been supplied. Jira statuses were read only: SCRUM-291 To Do, SCRUM-295 In Progress.

### Remaining evidence and owner actions

| Acceptance | Completed check | Required next action |
| --- | --- | --- |
| External backend health/frontend monitoring | Two successful public monitor listings and direct endpoint reads | **Mohamad:** redacted active settings showing full target URLs, HTTP/status/timeout rules and selected 300-second cadence |
| Alerts reach the team | README declares owner email + team Discord | **Mohamad:** redacted channel assignment and genuine down/up receipts; never publish recipient addresses or webhook secrets |
| Disposable outage, counted downtime and recovery | Prior private test-stack restart evidence remains preserved | **Mohamad with Hashem verification:** provide a monitored disposable target; execute the existing safe stop/recover procedure, then collect provider timestamps/duration and matching delivered receipts. Do not stop the live Railway service. Public GETs cannot substitute for this acceptance. |
| Honest measurement window/planned deploys | 28 November monitor creation and written no-pause policy | **Mohamad:** state when hosting settled and monitoring began; supply maintenance/pause settings and provider-counted planned-deploy outage evidence. Do not extrapolate uptime over unobserved days. |
| README/status link | Verified in the complete #193 diff | Feature owner follows normal review/merge process; #193 is not merged by this task |

These remain evidence dependencies, not passing assertions. Without owner-account evidence and an external monitor on an owned disposable target, the remaining outage/alert verification cannot safely be executed here.

## Metrics-prefix defect — unresolved

Latest develop still contains `path.startsWith("/actuator")` in `RequestMetricsFilter.shouldNotFilter()`. The [report already sent to Moustafa](https://github.com/Wassel-CMPS271/Wassel/pull/187#issuecomment-7246906159) has no owner response or supplied fix. An ordinary `/actuator-not-an-endpoint` request must increase the request count by **1**; it incorrectly increases by **0** and loses its latency sample.

Read back the latest completed [independent job on c340397](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46198393779/job/141144736845): **17 criteria, 16 passed, 1 failed, 0 errors/skips**. The sole failure remains `aLookalikePrefixIsNotAnActuatorEndpointAndMustBeCounted`, expected 1 versus observed 0. All four authorization/access and five notification-delivery criteria passed. These are actual already-executed results, not a new local Java run.

**Moustafa's next action:** retain normalized paths and exclude `/actuator` exactly or `/actuator/` descendants, plus the metrics-read endpoint; add the lookalike author regression and run the unchanged independent criteria on the fixed source. The proposed fix remains unapplied by this verification branch. No duplicate report/comment or artificial expected-failure was added.

## Necessary checks executed and existing evidence

- **93/93 verifier controls passed locally**, 0 failures/skips/cancellations, exit 0, 7.93 seconds. They validate the coverage/load/monitor/parser/metrics verification tools, not production monitoring acceptance.
- The five public observations above actually executed. Sanitized [source, CI and observation evidence](evidence/2026-11-29-monitoring-follow-up.json) records precise timestamps, statuses and limits; raw captures remain ignored.
- Normal [push CI on c340397](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46198393918) and [PR CI on c340397](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46198397772) passed. The separate metrics verdict remains red as recorded above. New push results must be checked on the new actual SHA in [PR #183 Checks](https://github.com/Wassel-CMPS271/Wassel/pull/183/checks), without inferring success from older runs.
- No long load replay, coverage negative-control run or gated pool measurement was repeated. Saved post-SCRUM-289 results and real coverage-rejection evidence remain preserved in [the 28 November refresh](2026-11-28-refresh.md) and earlier reports.
- Previously documented coverage policy mismatch (**94.7 versus 94.72**), owner daily readings still ending 22 November, load workload/quota/SLO discrepancies and health-body contract issue remain. Source has not changed, so no new pass is claimed for them. The documented 1,217.2911ms sign-in p95 is a dated failed candidate result, not current-develop performance sign-off.
- Report/evidence consistency and `git diff --check` passed before commit. No test or production file changed.

**Verdict:** useful verification evidence is refreshed, but acceptance remains incomplete. **Keep PR #183 Draft.** Complete Moustafa's metrics fix, Mohamad/Hashem's monitoring evidence and disposable outage test, and the existing coverage/load owner resolutions before final independent sign-off. No merge was performed.
