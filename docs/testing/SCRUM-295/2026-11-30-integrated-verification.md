# SCRUM-295 — integrated metrics fix and remaining verification

Updated **30 November 2026, Asia/Beirut**. Existing [PR #183](https://github.com/Wassel-CMPS271/Wassel/pull/183) remains **Draft**. Earlier reports are preserved; their old "prefix unfixed" and "#193 unmerged" observations are superseded by this source-labelled report.

## Git worktree and accepted-source integration

Confirmed `git rev-parse --is-inside-work-tree` = `true`. The real worktree is `C:/Users/User/Desktop/Wassel/tmp/SCRUM-295`, on **test/SCRUM-295-independent-s5-checks**, backed by common Git directory `C:/Users/User/Desktop/Wassel/.git`. The folder name `tmp` does not make this a ZIP extraction. No new clone or branch checkout was needed; the existing correct branch started clean at **464c990**.

Fetched and merged accepted develop **adab091ba6785ee89e838721f2eea1718a08d1ef** in normal two-parent merge **dc9bfbcd60dfd178c2b27ee44d8f35438302c971**. No conflicts or history rewrite. Verified ancestry of owner fix **07fbf15fa38d676c24e43abdb8906350af9abf70** and monitoring merge **bab1e650de7d3ba4368e5205979c7bbac99494c0**. Production source matches develop exactly; all **36 original verifier/test/workflow files** are unchanged. No teammate production edit, branch modification, force push, test weakening, Jira transition or PR merge was performed.

## Metrics/security/delivery — previous failure resolved

The unchanged [actual-source PostgreSQL job](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46431878823/job/141893487161) executed on **dc9bfbc**:

| Independent suite | Actual result |
| --- | --- |
| Request metrics and counters | **8/8 passed** |
| Role/security, scripted counters, lockout and health privacy | **4/4 passed** |
| Notification delivery, retry, expiry, mute and interruption | **5/5 passed** |
| Total | **17 passed, 0 failures, 0 errors, 0 skips**, BUILD SUCCESS |

PostgreSQL **16.16** and Flyway **18 migrations to v18** actually ran. The previously red `aLookalikePrefixIsNotAnActuatorEndpointAndMustBeCounted` now passes its original expected-count assertion. Production excludes only exact `/actuator`, `/actuator/` descendants and the metrics read endpoint, so the lookalike ordinary path is counted. The owner also added a regression in 07fbf15. No assertion was changed to obtain the pass.

Downloaded the [sanitized results artifact](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46431878823/artifacts/15384999316) and verified SHA-256 **0c3f4881cdbdd6eb6f2059653b304a6570ba340b79bf617d4728b3dbcfb3cd0e** against GitHub metadata. The evidence records every executed test identity. Earlier 16/17 failures and the [original defect handoff](https://github.com/Wassel-CMPS271/Wassel/pull/187#issuecomment-7246906159) remain historical evidence, not current failures. Local verifier controls also passed **93/93**, no failures/skips, exit 0, 3.36 seconds; those are verifier controls, not feature acceptance.

## Monitoring — merged, but independent outage/alert sign-off incomplete

[PR #193](https://github.com/Wassel-CMPS271/Wassel/pull/193) is **merged** (29 November, merge bab1e65), its approved final head is **9551e4a**, and Jira SCRUM-291 is **Done**. Its README/status-page link and target/cadence/contact/deploy policy are now in develop and this branch. No Jira status was changed here. A merged documentation/configuration ticket does not itself establish the outage evidence required by SCRUM-295.

Five bounded public GETs at approximately **15:09:36 Beirut / 13:09:36 UTC on 30 November** all returned **200**: [status page](https://stats.uptimerobot.com/0oDCmNKnPa), public monitor feed, incident feed, [backend health](https://wassel-production-a0724bec.up.railway.app/actuator/health) and frontend. No sign-in, load, alert, deployment or outage was induced.

- Both HTTP(s) monitors (**804836042 / 804836043**) reported up at observation time. Creation dates remain 28 November (provider creation timezone unspecified), `lastDowntime` is null, and the public incident count is **0**. A displayed 30/90-day ratio is not proof that the entire window was observed.
- Exact target URLs remain hidden (`url: null`); selected cadence, timeout and alert contacts cannot be established from public names. README documents 300-second polling, owner email and team Discord, not delivered receipts. Jira still has no monitoring attachments and only the prior independent-test handoff comment.
- **Mohamad, with Hashem verification:** provide redacted active settings showing full health/frontend URLs and 300-second interval, active team destination assignments, genuine down/up receipts and provider-counted downtime/recovery on a monitored **disposable** stack. Record actual start/window and planned-deploy downtime. Do not stop the public Railway service. Access to private settings/receipts and an owned monitored disposable target was not supplied, so the remaining acceptance cannot safely be executed here.

## Coverage — native checks pass; strict policy/documentation issue remains

Independently downloaded and digest-verified the actual **dc9bfbc PR CI** coverage artifacts; no new negative-control or long regression run was manufactured:

| Scope | Measured covered / total | Result |
| --- | --- | --- |
| Backend LINE | **3,751 / 3,874 = 96.824987%** | Above unchanged native **94.7%** floor |
| Frontend lines | **4,906 / 5,297 = 92.618463%** (Vitest display **92.61%**) | Above unchanged native **86.6%** floor |

[Backend artifact](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46431888939/artifacts/15385996967) and [frontend artifact](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46431888939/artifacts/15384894023) digests and raw numerators are in the sanitized evidence. Prior real native coverage-rejection experiments remain preserved; unchanged floor/runner code was checked and those expensive controls were not repeated.

The unchanged strict policy auditor still rejects **94.70 < 96.72 - 2 = 94.72**. This is a floor precision/policy discrepancy, not evidence that current measured coverage is below the native floor. **Mohamad:** document approved rounding or raise the floor consistently; no baseline/floor was lowered here. The owner daily-reading table still ends **22 November**. This independent report supplies a genuine 30 November reading; the owner must maintain the requested daily publication.

## Health contract — privacy passes; legacy exact-key comparison still unmet

The live public response is still `{"groups":["liveness","readiness"],"status":"UP"}`, with no observed `components`, `details` or database disclosure. The **17-test security/privacy requirement passes** unchanged. The merged README now correctly says status UP **in the body**, rather than showing a status-only exact response; SCRUM-290 requires health as the only public actuator path and does not specify an exact JSON key set.

The older private-HTTP verifier's stricter `keys == ["status"]` assertion is retained unchanged. Applied to the fresh public payload it still fails because `groups` is present. **Moustafa/Mohamad:** reconcile that legacy exact-shape expectation with the approved health/privacy contract before calling the legacy guard complete. This is no longer reported as proof of a component-data leak or as the still-unfixed metrics defect. No assertion was silently removed or relaxed, and the old full HTTP/restart suite was not rerun or relabelled as current-source evidence.

## Load verification — no disruptive replay run

Re-audited the three saved owner summaries through the unchanged parser: each still lacks **actual elapsed duration** and **backend-only steady request rate**. Native threshold success cannot fill those missing measurements. The script, owner report, quotas and performance thresholds are unchanged from the preserved accepted-source audit.

- Required Jira workload remains **40–50 RPS for 10 minutes, 300 users and 100 sign-ins/minute**, p95 under **1 second**, zero 5xx after SCRUM-289. The script still models approximately **60 RPS** and allows **3 seconds** for password/whole sign-in; no approved exception appears in the ticket/comments inspected.
- Default authentication-email cap remains **120**, versus **300 setup authentications + 100 burst sign-ins**. Prior full-default attempts exhausted that cap. Do not raise quota, bypass real 2FA or spend real provider capacity merely to force a pass.
- The preserved exact post-H burst achieved **100/100 real password/2FA sign-ins and zero 5xx**, but **1,217.2911ms p95** failed the retained one-second check. This is a **24 November candidate measurement**, not a new integrated-develop benchmark. Earlier pre-H replay reached **60.2475 RPS**, outside the unchanged band.

**Mohamad/Hashem:** agree representative host/provider capacity, quota, workload and SLO; then supply one final approved current-source replay on an isolated capped stack with slow fake mail, routing stub, measured duration/rate and original assertions. No load, gated pool measurement or deployment was run in this continuation.

## General checks and preserved unrelated frontend failure

[Normal PR CI on dc9bfbc](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46431888939) passed: frontend **2,140 passed**, 1 existing expected failure, 5 existing skips, 129 files, lint/build passed; Maven **2,037 total, 0 failures/errors, 5 existing skips**, BUILD SUCCESS.

The [push frontend job](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46431878882/job/141893486874) failed the **existing unchanged** route keyboard test `picks a card up with Space on its handle and cancels with Escape` (`routes/[routeId]/page.test.tsx:311`, pickup announcement not found): **2,139 passed / 1 failed**, plus existing expected failure/skips. A bounded selected-case local run with `--repeats=2` also failed. The file and production source match develop; the same-source PR suite passed, indicating order/timing-dependent coverage that **Majd** must investigate. No source, timeout, assertion or test declaration was changed to conceal it. The selected-case run filters out unrelated cases; it does not add skips to the source.

Report/evidence consistency and `git diff --check` are checked before publication. [Sanitized integrated evidence](evidence/2026-11-30-integrated-verification.json) preserves the failed checks, artifact hashes, exact successful criteria, measured counters and limitations. Raw logs, signed download URLs, credentials and generated artifacts remain ignored. Final report commits contain documentation/evidence only; their actual automatic checks are visible in [PR #183 Checks](https://github.com/Wassel-CMPS271/Wassel/pull/183/checks), and are not assumed green from dc9bfbc.

**Verdict: metrics-prefix defect resolved and independently verified; SCRUM-291 merge verified. Keep PR #183 Draft.** External alert/outage evidence, load acceptance, coverage-policy/daily documentation and legacy health-contract reconciliation remain; the unrelated routing test failure is preserved for its feature owner. No PR was merged and no Jira status changed.
