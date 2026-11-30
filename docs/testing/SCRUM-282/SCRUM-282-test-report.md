# SCRUM-282 — Independent operations UI tests

## Develop synchronization — 30 November 2026

Majd [formally approved c78837e](https://github.com/Wassel-CMPS271/Wassel/pull/151#pullrequestreview-6104839901) on 29 November. Merged latest fetched develop **d9929f4851be2466535db1bfaff00d5fb6763bab** into the existing branch, preserving both histories. The only conflict was `frontend/.gitignore`: retained the exact union of both sides' rules and exceptions, including Address, Driver, Transport, Inbox, tracking, dual-UI launchers and generated test results. Eleven representative generated/evidence/environment paths remain ignored; source and Yarn exceptions remain unignored.

All seven approved acceptance/reporter files are unchanged (normalized-content/hash comparison with the pre-merge snapshot). **72 passed, 0 failed/skipped**, 7 files, exit 0, **31.33 seconds** on merged source. Full frontend **ESLint passed**, exit 0. No teammate production fix or assertion change was made; accepted production updates come directly from develop. See [sanitized preservation/test evidence](2026-11-30-develop-sync-evidence.json).

A concurrent remote update by Hashem (**b096a35**) had already merged the same develop parent while this verification was running. Integrated that commit without rewriting either history; its application code, tests and workflows match the locally tested merge. Retained his exact ignore-file layout (the only difference was block order), along with local merge **da73e4d** and the report updates. All ignore-rule checks still pass. No additional functional rerun is needed for identical tested source.

### Post-merge browser cleanup correction

The actual [operations CI on 4d1c0fa](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46416723779/job/141841193594) ran both scenarios: **address passed; replay failed only at route cleanup**, expected DELETE 204 but received 409. The newly accepted active-run deletion guard deliberately refuses deleting a route while its run is in progress. All replay/receipt/count/Inbox/mobile assertions ran before this failure; no success is claimed for that failed scenario.

Hashem concurrently supplied the same lifecycle correction in **975fcd4** on this branch. Preserved his exact `operations-replay.e2e.ts` implementation: track the started run path, call the real driver end endpoint and require **200**, then still require route deletion **204**. Integrated it without overwriting his implementation or rewriting either history; the alternative unpublished local cleanup strategy **66a6b1d** remains preserved as an ancestor. All original published replay/privacy/authentication/persistence/idempotency assertions and the 204 cleanup failure gate remain. No production guard was changed or bypassed.

Focused ESLint passed and Playwright compiled/collected both scenarios (**2 collected, exit 0**); discovery is not a new browser pass. Fresh PostgreSQL/Flyway execution on the new pushed SHA is required in the Checks tab below. The 72-case local acceptance result remains valid: those seven files and their imported application modules are unchanged by this E2E-only correction.

The existing full regression, coverage, build, Maven and PostgreSQL/browser gates run on the pushed merge SHA. Read those actual results in [PR #151 Checks](https://github.com/Wassel-CMPS271/Wassel/pull/151/checks); the completed c78837e runs below are preceding-head evidence, not claimed as new merged-head executions. SCRUM-301 remains separate feature-owner work. No PR was merged into develop and no Jira status changed.

## Current review revision — 29 November 2026

Addresses both remaining requests in [Majd's 28 November review](https://github.com/Wassel-CMPS271/Wassel/pull/151#pullrequestreview-6099819615). Starting head: **5c8565be4c050f98bb29be7fd75ec506f411fb3f**. Inspected develop: **f29b72ec69b4c22389c7a3b9b2d77d06a426f757**. No production code, teammate branch, Jira status or merge decision was changed.

### Assertions and preserved coverage

- Roster network/500 and 401/403 decision cases now reject private server text anywhere in the page, including when appended to a correct friendly message. Admin's outage privacy check uses the same whole-page text assertion. Positive error wording, retained rows, authentication, retry and no-false-success checks remain.
- The paused polling case checks the complete freshness/control group for a `Live` label, including embedded/nested/sibling text. It also rejects an embedded `Live estimate` label and still requires the visible timestamp and explicit no-live-estimate explanation. It no longer depends on whole-node exact matches.
- Removed three redundant reassignment assertions: the complete returned receipt is already compared with the updated server DTO; the source fixture constant was not evidence of a server transition. The exact seen-driver guard, authenticated POST and payload checks remain.
- All **71 independent acceptance cases** remain: queue/state 16, GPS permission/transport 5, roster 13, address client 10, live control/client 20, Admin 7. The safe-reporter regression adds one case. No test was skipped, marked expected-failure or weakened by this revision.

### Executed local verification

| Check | Actual result |
| --- | --- |
| Six acceptance suites + safe-reporter regression | **72 passed, 0 failed, 0 skipped**, 7 files, exit 0, 27.19 seconds |
| Full frontend ESLint | **Passed**, exit 0 |
| Isolated regression probes | **Both deliberate defects detected**: appended private detail in HTTP 500 alert and embedded Live label in stale status. 33 cases: 31 passed, exactly those 2 failed, 0 skipped, expected exit 1, 12.05 seconds |
| Whitespace review | `git diff --check` passed |

The probes mutate only disposable **test copies' DOM**; production modules and normal test files contain no injections. Their expected failures are not failures of the current application. A portable [sanitized assertion-evidence summary](2026-11-29-assertion-evidence.json) records case names, counts and source hashes; raw logs and generated artifacts are excluded from Git.

Reproduce the normal slice from `frontend/`:

```powershell
npm test -- src/independent/operations 'src/app/(admin)/admin/operations-auth.independent.test.tsx' e2e/safe-summary-reporter.test.ts --maxWorkers=2 --cache=false --fsModuleCache=false --configLoader=native
npm run lint
```

### Verified CI evidence

These completed runs tested the **approved c78837e** review head. They are explicitly preceding-merge evidence. Results for the 30 November develop synchronization must be read on its actual SHA in [PR #151 Checks](https://github.com/Wassel-CMPS271/Wassel/pull/151/checks); previous passes are not relabelled as new-head runs.

| Completed CI evidence on c78837e | Actual result and portable evidence |
| --- | --- |
| Shared pull-request CI | [Run 46235176943](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46235176943) **passed**; frontend regression **1,924 passed**, 1 existing expected failure, 5 existing skips; 118 passing files; lint and production build passed; line coverage **92.06% (4,665/5,067)** exceeds unchanged 86.6% floor |
| Shared push CI | [Run 46235172705](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46235172705) **passed**; frontend **1,892 passed**, 1 existing expected failure, 5 existing skips; 116 passing files; backend Maven **1,984 tests, 0 failures/errors, 5 skips**, BUILD SUCCESS |
| Real operations browser scenarios | [Run 46235176897](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46235176897) **passed**, **2 scenarios** against PostgreSQL/Flyway: address decisions and offline replay; 8.4 seconds of browser tests |
| Portable artifacts | [Frontend test results](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46235176943/artifacts/15299850820), [frontend coverage](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46235176943/artifacts/15299840897), [operations acceptance evidence](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46235176897/artifacts/15300015465) |

Majd independently inspected the **5c8565b** operations artifact (run [46140518827](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46140518827)): it held only the safe summary and two reports. That inspection is not claimed for the c78837e or new merged-head artifact. Credentials, raw authentication/mail/backend logs, traces, screenshots and video are excluded. The existing branch-ineligible Parent independent workflow was conditionally skipped; it was not disabled by this revision.

Standalone TypeScript checking previously recorded **13 existing unrelated test-fixture diagnostics**, with baseline and changed-branch output byte-identical and zero introduced diagnostics. This revision does not change those fixtures or claim that standalone check passed. Full regression, Maven, production build and browser execution use the existing CI gates; they were not needlessly repeated locally for these assertion/report edits.

### Scope and review readiness

The not-started rows and pre-start reassignment requirements belong to [SCRUM-301](https://majdhalabi.atlassian.net/browse/SCRUM-301), **To Do**, assigned to Majd. His [recorded scope split](https://github.com/Wassel-CMPS271/Wassel/pull/151#issuecomment-7244864376) explicitly says they do not hold PR #151. Head lateness still requires a product/backend contract decision and is excluded from SCRUM-301. See the [separate feature follow-up](SCRUM-274-feature-blockers.md) for ownership and future acceptance; no speculative API or feature implementation is included here.

Both remaining test/report requests are addressed and Majd formally approved **c78837e**. Merge readiness after this develop synchronization still depends on current-head CI and GitHub's review/merge policy. No missing SCRUM-301 behavior is counted as passing acceptance, and no merge is performed by this task.

### Preserved history

The **operationsCandidate loader and `WASSEL_*_CANDIDATE` selectors were removed in 8bd4031**. They appear only in [historical evidence through 28 November](history/through-2026-11-28.md), alongside dated results and superseded Draft/blocker statements. Current tests use normal imports and real API clients behind stubbed fetch. Earlier failures and raw evidence remain preserved; archived statements are not current test commands or approval gates.
