# SCRUM-295 — independent verification completed on 1 December

Date: **1 December 2026, Asia/Beirut**. [PR #183](https://github.com/Wassel-CMPS271/Wassel/pull/183) stays **Draft**. This report supersedes the earlier missing-alert-receipt and unreconciled-health observations. Historical failures and raw measurements remain preserved in their dated reports.

## Source and scope

Used the existing real Git worktree `C:/Users/User/Desktop/Wassel/tmp/SCRUM-295`, branch `test/SCRUM-295-independent-s5-checks`. Normally merged accepted develop **8b2ce62e8ee407983a7216573c516c182bcfdab0** in **785f97f**, preserving all history and tests. The new develop includes the original focus-test owner's fix **6c2bf91**, monitoring proof PR **#208 / SCRUM-304**, reliability readings **#210 / SCRUM-303**, and other reviewed changes. Production implementation and frontend dependency manifests match develop. The test-only Admin synchronization fix described below is on this branch; no teammate branch was modified.

Jira was read, not changed: SCRUM-295 currently says **In Review**, while the GitHub PR remains Draft. SCRUM-290/291/292/293/304 say Done; those statuses are not used as substitutes for verification. This continuation ran lightweight verifier tests and five public read-only requests. **No new k6 replay, mail burst, service stop, deployment or expensive coverage-negative experiment was run.**

## Coverage: exact correction, with original rejection preserved

The approved SCRUM-292 rule is a floor at least Day 1 minus **two percentage points**, never lowered. There is no approved downward-rounding exception.

| Scope | Frozen Day 1 | Required minimum | Existing floor | Verdict |
| --- | --- | --- | --- | --- |
| Backend | 96.72% displayed; 3,331 / 3,444 = **96.718931475%** | **94.72%** at two-decimal precision (raw-ratio minimum 94.718931475%) | **94.70%**, JaCoCo `<minimum>0.947</minimum>` | Policy discrepancy remains |
| Frontend | 88.58% displayed; 3,763 / 4,248 = **88.582862524%** | 86.58% from displayed baseline; raw minimum 86.582862524% | **86.6%** | Already conservative; do not lower |

**Exact owner correction:** raise the backend JaCoCo minimum to **`0.9472`**, publish **94.72%** consistently in `docs/quality/README.md` and backend guidance. If retaining one-decimal floors, round **up to 94.8% / `0.948`**. Do not change Day 1 to justify 94.7, round the minimum down, or add tolerance to make it pass. These production/build-owner files were not modified here. **Mohamad implements; Hashem verifies.**

The original test rejecting 94.7 is unchanged. New controls accept exactly 94.72, reject 94.719, and establish the conservative one-decimal option. The policy auditor remains fail-closed.

SCRUM-303 now adds a genuine **1 December** row: owner-reported CI [46591794939](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46591794939), develop **9b473fe**, backend **3,807 / 3,935 = 96.747141042%**, frontend **4,992 / 5,383 = 92.736392346%** (Vitest display 92.73%). Arithmetic was checked here; these latest artifact counts are attributed to the merged owner report, not described as a new artifact download or local coverage run. Earlier independent digest-verified coverage readings and real native negative controls remain linked in the [30 November report](2026-11-30-integrated-verification.md).

The owner daily table now has 22 November and 1 December; intermediate daily publication gaps remain. Missing historical daily rows must use genuine dated CI readings, never invented interpolation. Current coverage exceeding a native floor does not resolve that floor's policy discrepancy.

## SCRUM-293: script-to-acceptance comparison

Reviewed Jira's unchanged criteria, `loadtest/load.js`, `seed.sql`, Compose, the author's report, SCRUM-303's follow-up, and our existing post-H evidence.

| Requirement | Existing evidence or discrepancy | Independently completed correction | Still required |
| --- | --- | --- | --- |
| About 1,000 students, 40 buses, 800 parents | Original SQL and prior actual environment verification match | Keep dataset/capped-stack/hash checks | Current-source replay evidence |
| 300 steady concurrent actors | Original scenarios are 260 parents + 40 drivers | Full audit now requires observed 260/40 actors, active-VU peak and measured steady duration | Actual execution; a peak alone does not prove sustained concurrency |
| 40–50 backend RPS for 10 minutes | Owner models about 60 RPS; preserved independent replay **60.2475** is outside band. Aggregate rate includes setup/provider/burst traffic; older summaries lack actual duration | Add 2 seconds of parent think time, preserving every original request. Analytic estimate **260 × 1.3 / 8 + 40 / 10 = 46.25 RPS**. Count only actual `phase:steady` parent/driver HTTP metrics; record elapsed steady time | **Prepared and syntax checked, not benchmarked.** Actual observed rate must still be 40–50; estimate cannot pass acceptance |
| p95 strictly under 1 second | Author permits 3 seconds for password and whole sign-in, explicitly an author-chosen exception; Jira does not approve it | Preserve original thresholds and append `<1000ms`; audit phase and whole-sign-in latencies separately so fast requests cannot mask slow sign-ins | Historical post-H **1,217.2911ms** still fails. Current-source strict result unavailable |
| 100 real sign-ins/minute | Prior targeted candidate completed 100 real password/2FA flows but failed the latency limit | Require exactly 100 completed iterations, zero failed sign-ins/checks, and measured burst arrivals inside the minute. Report arrival window explicitly; it is not invented from intended rate | Current integrated run with successful actual authentication |
| Zero 5xx and successful functional checks | Existing custom errors/functional thresholds useful; a fast 401 is not success | Full audit now requires explicit zero 5xx, zero auth/check failures, and the original failed-request-fraction limit | Actual current-source measurements |
| Slow fake mail, routing stand-in, no real quota, capped host | Prior isolated environment proof exists; Compose has 800ms fake mail, no road key, capped backend/PostgreSQL and internal-only network | Preserve these safety/resource checks and original native failure exits | Mohamad identifies representative deployment/provider limits; Hashem verifies comparability |
| Default capacity supports workload | Default auth-email cap **120**, while **300 setup + 100 burst = 400** sends are needed | Document the capacity mismatch; no quota, 2FA or rate-limit bypass added | Owner decision/configuration and one approved final replay. SCRUM-303 reports a cap-5000 run, but its raw output is absent and it does not prove default-capacity acceptance |

`inspectSchoolLoad()` is now the CLI/full-replay acceptance path: **17 measurable gates**, incomplete if phase/actor/burst evidence is absent. The older five-gate `inspectSteadyState()` remains an explicitly narrower observation API, not whole-school acceptance. New negative controls preserve 1-second boundaries, high RPS, short duration, missing fields, failed sign-ins, failed business checks and actor/burst mismatches. Historical results are not rewritten.

The independent entry changes only pacing, stricter thresholds and measurement. Original callbacks, real password/2FA, all business requests and all original native thresholds remain. The extra think-time entry is **not** claimed to be runtime validated by syntax checks or synthetic controls.

## Health contract reconciled without losing security checks

Approved evidence: merged README says status UP **in the body**; `HealthEndpointTests` requires UP and forbids components/details; SCRUM-290 preserves the only public actuator route. None requires an exact one-key JSON object. The live body exposes only `status` and the standard `groups: [liveness, readiness]` names.

Added shared independent `verifyPublicHealth()` and used it in the HTTP metrics verifier, monitor probe and private restart verifier. It accepts UP/DOWN plus optional bounded, unique standard group names; rejects all unexpected fields, component/details/database/version/credential/link payloads, nested group objects and unknown groups. Healthy callers still require HTTP200 and **UP**; DOWN is never converted into success. Invalid health payloads cannot masquerade as an expected outage. Missing/non-health actuator access and every role restriction remain tested.

The obsolete private verifier's exact `keys == [status]` comparison is corrected against that approved contract. This resolves an independently invented shape restriction, not a demonstrated data leak. New positive/negative loopback and unit tests verify both safe Spring responses and rejected leaks. No backend actuator/security configuration changed.

## Monitoring evidence independently reviewed

Merged [SCRUM-304 proof](../../quality/uptime-alert-proof-2026-12-01.md), [raw check log](../SCRUM-304/target-check-log.txt), actual DOWN/UP email and Discord screenshots, resolved incident, and monitor screenshot were inspected.

- Same disposable tunnel target appears in receipts/logs. Log shows initial HEAD401, subsequent HEAD200 after the proxy adjustment, repeated intentional HEAD502 while stopped, and final HEAD200.
- Incident screenshot: **07:53:14 → 08:03:30 Beirut**, **10m16s = 616 seconds** provider-counted downtime. Email/Discord show DOWN and UP; email content times are UTC and do not establish mailbox delivery latency.
- Owner-recorded stop/recovery imply **4m51s detection** and **2m47s recovery detection**. Those command times come from the owner's report; the provider/check times have direct screenshot/log support. Do not confuse provider-counted downtime with reported approximately12m20s physical outage.
- Earlier false401 incident is preserved, not hidden: **5m05s**, making monitor total **15m21s** over two incidents. The intentional test is only the 10m16s incident.
- Cleanup of temporary monitor/target and untouched real monitors is documented by the owner; it was not performed again here. The initial team-announcement record is still absent.

**Correction:** earlier reports saying "no delivered alert receipts / no counted downtime" are obsolete. The supplied owner-run outage now has independent documentary corroboration. This continuation did not itself stop a target or claim access to the vendor account.

Five fresh bounded public reads are preserved in [sanitized evidence](evidence/2026-12-01-independent-completion.json): actual backend **GET200**, **HEAD401**, frontend **HEAD200**, both public monitor feeds200. Both real monitors are currently up in the public feed; exact target URLs/method/cadence/contact assignments remain hidden. The public incident feed still has zero events because the disposable monitor was not attached to it and was deleted; that does not contradict the screenshots.

**Mohamad, with Hashem independent verification:** show the real backend monitor's full URL and HTTP method and resolve the HEAD401 versus green-monitor discrepancy. The disposable test's HEAD→GET proxy is not evidence that the real monitor checks the correct deployed health path. Confirm both live checks' 5-minute cadence, active team destinations, and ongoing counted planned-deploy downtime. The owner now documents the true roughly3-day observation window and tiny production metrics sample; those are improvements, not a month-long SLA or99% reliability proof.

## Executed lightweight checks and CI policy

- **127/127** independent controls passed:123 general positive/negative controls (11.34s) plus4 executable ESM adapter controls (0.43s), **0 failed, 0 skipped**. Adapter controls verify preserved callbacks/thresholds, extra pacing, scoped request counts, missing-data handling and token redaction using synthetic k6 modules. These are not a k6 benchmark or provider-delivery claim.
- JavaScript syntax checks passed for modified verifier/entry scripts. Three workflow YAML files parsed; trigger/scope guards checked. `git diff --check` passed before publication.
- Current-source **17-criterion PostgreSQL metrics/security/delivery workflow** and ordinary backend/frontend CI remain automatic on push. The earlier namespace defect is fixed, not reopened by a stale snapshot.
- Historical pinned-snapshot negative/load experiments now require explicit `workflow_dispatch`. Updated post-H replay accepts a full reviewed SHA, verifies backend/load checkout equality and stamps real source metadata. It runs only by explicit dispatch or the dedicated **`scrum295-approved-replay`** label on PR183. The label path supports feature-branch execution before the workflow reaches the default branch. **No dispatch or label was applied here.**
- This prevents a small verifier push from silently repeating10-minute loads, outage/restart or historical full coverage experiments contrary to the current request. All native assertions, error exits, resource checks and owned-stack cleanup remain. A nonexecuted replay is **NOT TESTED**, never counted green acceptance.
- Final pushed-head CI is authoritative at [PR #183 Checks](https://github.com/Wassel-CMPS271/Wassel/pull/183/checks). Results from54b0623 or the merged develop run are not presented as that final head's result.

## Verdict and precise remaining actions

### Actual pushed-code CI checkpoint and small test-only compatibility fix

Verified actual **6ebfaff1b592d97df7af94b246b45fed7281b6e8** jobs, not a historical green run:

| Check | Actual result |
| --- | --- |
| [Push audit controls](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46602988439), [PR audit controls](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46602995974) | **123 +4 =127 passed**, no failures/skips |
| [Current-source PostgreSQL metrics/security/delivery](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46602988363/job/142488645770) | **17 passed**, zero failures/errors/skips; actual18 Flyway migrations |
| [Push CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46602988389) | All7 jobs passed; Maven **2,062 tests, zero failures/errors,4 existing skips**; frontend **2,192 passed,1 existing expected failure,5 existing skips** (134 files), ESLint/build passed |
| [PR CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46602995944) | Backend/browser jobs passed; frontend **2,191 passed /1 failed**, plus existing expected failure/skips |
| Parent Inbox, tracking, integrated Driver/Parent, Transport browser workflows | All passed on the same head; Parent independent-acceptance workflow was skipped by its pre-existing gate, not claimed executed |

The new PR-only failure is **`frontend/src/app/(admin)/admin/transport/page.test.tsx:236`**, test `holds the picker to the limits of the server: nothing before 2020, nothing after its today`: expected `max="2026-11-02"`, received **null**. Its original Git blob **2e0ab4094ad7b7c23918bedb97f62a65ddc43afb** matches develop exactly. This is separate from the older student-focus failure fixed by6c2bf91.

The Day input is always mounted, deliberately disabled while `today` is undefined; `setToday(answer.date)` runs only after the real client answer. `findByLabelText("Day")` therefore does not wait for the server bound. The push full suite passed; a bounded original-case check also passed with **repeat x2** (35 other tests filtered by `-t`, no source skips added). This shows nondeterministic synchronization; the original CI failure remains recorded.

Applied the smallest test-only correction on **our PR branch**: use Testing Library `waitFor` around the exact existing `max` expectation in both affected date-bound tests. `min`, `max`, value and all other functional expectations remain unchanged; no timeout was increased, no retry or skip added, no production component or teammate branch edited. **The complete Admin Transport page suite passes36/36, zero failures/skips (19.13s); scoped ESLint passes.** This resolves the independently actionable compatibility defect rather than waiting for an owner to change production. Final post-fix CI remains attributable to its actual head at PR Checks;6ebfaff's failed PR run is not relabelled green.

**Not ready to submit as complete; retain Draft.** Independently completed: health reconciliation/security controls, exact coverage correction and boundaries, strict load audit/measurement preparations, updated-source replay tooling, and monitoring receipt/log reconciliation.

1. **Mohamad / Hashem:** raise and verify the backend coverage floor; fill genuine missing daily readings.
2. **Mohamad / Hashem:** settle representative host/provider/auth-email capacity and supply one final approved isolated current-source40–50RPS/10min/300-user/100-sign-in result with strict1-second p95 and zero5xx. Preserve the existing quota and latency failures until then; a cap-raised run cannot be silently relabelled as default behavior.
3. **Mohamad / Hashem:** verify actual live monitor health URL/method and settings, given observed GET200/HEAD401, and sign off the supplied disposable evidence. Moustafa's metrics-prefix implementation is already resolved.

No Jira status, teammate branch/PR, production source, security rule or acceptance limit was changed; no force push or PR merge was performed. Changes contain SCRUM-295 verification code, workflows/reports and the documented two test-only Admin assertion waits.
