# SCRUM-250 — Independent driver frontend verification

Updated **29 November 2026 (Asia/Beirut)** for [PR #148](https://github.com/Wassel-CMPS271/Wassel/pull/148), branch `test/SCRUM-250-driver-screen-tests`, targeting `develop`. This is a **regular PR, not Draft**. Majd's [latest formal review](https://github.com/Wassel-CMPS271/Wassel/pull/148#pullrequestreview-6099690316) requests changes; independent re-review/approval remains his decision. No approval or merge is implied by this report.

Production source matches accepted develop **f29b72ec69b4c22389c7a3b9b2d77d06a426f757**. Work began clean at **45d33eeaf19fcad515717811562d99c6c4a1f510**. Only owned tests, test tooling/workflow and reports changed; no teammate production file, branch, Jira status or existing functionality was modified.

## Six review requests addressed

| Request | Result |
| --- | --- |
| Real API-client boundaries | Moved the existing 409 and 500/429/408 UI scenarios into `frontend/src/app/(driver)/driver/confirmation-client.independent.test.tsx`, with **no runs/replay/request module mocks**. The actual page, queue, clients and `request()` run against stubbed `fetch`. Tests assert exact PUT path, cookies, JSON headers, `{ status, clientRequestId }`, valid UUIDs, same-key retry and new-key fresh actions. Four additional cases in `frontend/src/lib/api/runs.independent.test.ts` verify actual `ApiError` class/status/detail and `retryAfterSeconds` mapping. Other UI-only tests retain explicitly scoped client spies. |
| Privacy | Whole-document `not.toHaveTextContent(detail)` assertions reject a backend diagnostic even when embedded in a longer message, both for run-action failures and real replay transport failures. Student isolation and generic live-status assertions remain. |
| Timer reliability | Removed the arbitrary real 50 ms sleep. Retry tests wait for the actual enabled Try again control and observable Sent/Done state; real timers remain throughout the render. No mid-render fake-clock switch or redundant post-success wait. |
| Coherent 409 fixture | A NOT_STARTED rejection now refetches a NOT_STARTED run, hides confirmation controls and requires a real Start POST before a fresh same-action/new-UUID tap can succeed. An additional table-conflict case refetches another device's PICKED_UP and offers only the legal Dropped off action, preserving scoped detail and no old-item retry. |
| Obsolete mocks/comments | Deleted all three `runs.sample` module mocks and the "Both source revisions" comments. Accepted real endpoint delivery still has its unmocked completion gate. |
| Current, reviewable report | This report records current PR/review state and portable repository paths. All earlier results/failure evidence are retained in the clearly marked [historical report](history/through-2026-11-28.md), whose obsolete readiness statements and machine-local references are not current prerequisites. |

## Additional review nits

- Maps/Call keyboard tests now actually press Tab and require both native links to receive focus; they retain exact destinations/tel handling and 44px height checks. This replaces the redundant href/implicit-tabIndex assertions.
- `.github/workflows/driver-acceptance-e2e.yml` no longer special-cases the feature branch in its push trigger. It retains PR-to-develop, develop-push and manual runs, with relevant source/runner/config/contract path filters. The existing job ID, PostgreSQL service, real browser scenario and failure behavior are unchanged.
- `frontend/e2e/review-driver.mjs` includes the moved transport suite in its optional candidate overlay. Its tracked-file preservation check runs after capturing the child result and cannot mask a real runner error/nonzero exit. Existing guarded launcher selection remains; production/shared runner files are untouched.

## Coverage retained and extended

All **65 original acceptance scenarios** and the **3 subsequent transient-status cases** remain. The four HTTP-error scenarios were relocated and strengthened, not deleted or skipped. Added **1 coherent table-conflict scenario + 4 direct replay-client mapping cases**: **73 independent tests** across six files.

| Suite | Cases |
| --- | ---: |
| `frontend/src/app/(driver)/driver/driver.independent.test.tsx` | 34 |
| `frontend/src/app/(driver)/driver/confirmation-client.independent.test.tsx` | 5 |
| `frontend/src/app/(driver)/driver/maps-call.independent.test.tsx` | 9 |
| `frontend/src/app/(driver)/driver/authorization.independent.test.tsx` | 7 |
| `frontend/src/app/(driver)/driver/real-endpoint.independent.test.tsx` | 1 |
| `frontend/src/lib/api/runs.independent.test.ts` | 17 |

Loading/empty/holiday, absent/all-absent stops, legal transitions, duplicate prevention, other-student actions, reverse-order receipts, Start/End failures, warnings/Cancel/Escape, authorization, maps/phone links and mobile acceptance coverage are preserved. The shared `frontend/src/test-support/driverContract.ts` and endpoint gate are unchanged. No test was newly skipped, marked expected-failure or weakened; no coverage floor or required check changed.

## Executed verification

| Check | Actual result |
| --- | --- |
| Complete independent acceptance/client slice | **73 passed / 0 failed / 0 skipped**, six files, exit 0, **31.39 seconds** |
| Repeat of transport-sensitive cases | **22 passed / 0 failed / 0 skipped**, exit 0, **11.35 seconds**; real-timer retries and both consistent 409 paths repeated successfully |
| Full frontend ESLint | Passed, exit 0 |
| Frontend production build | Passed, exit 0 |
| Standalone TypeScript | **13 pre-existing unrelated fixture diagnostics**, byte-identical to the saved baseline; **0 introduced**. Baseline/current SHA-256: `f79f114ca0a883ee654b80cd15aa8d1025f15e42ae7447cda583b4aeab372f26`. No accepted baseline file was edited. |
| Workflow YAML, optional launcher syntax, suite inclusion and `git diff --check` | Passed |

The initial added client-mapping probe used the wrong metadata property name; it was corrected to the existing public `retryAfterSeconds` field. All status/key/privacy assertions remain and the complete rerun passes. Existing React `act(...)` warnings are preserved in execution evidence; they are not hidden or classified as product failures.

The code revision **bc31aca3f8fb9772cea910e68e95148e6a690894** now has actual new hosted verification:

| Hosted check on bc31aca | Actual result |
| --- | --- |
| [Full frontend PR CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46199981045/job/141149839672) | **1,925 passed, 0 unexpected failures**, with **1 existing expected failure and 5 existing skips** (1,931 cases, 117 passing files); full audit/lint/build passed |
| Coverage | **92.26% (4,675 / 5,067)**; unchanged **86.6%** line floor passed |
| [Real integrated Driver browser](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46199981146/job/141149769800) | **1/1 passed**, actual PostgreSQL + Flyway seed, real authentication/2FA/business APIs; device GPS simulated |
| [Backend PR CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46199981045/job/141149839687) | Maven verify passed; no test failures/errors |

Normal PR authentication, absences, routing success/failure/cleanup and parent integration browser checks also pass on that code revision. The report-only UTF-8/header and hosted-evidence follow-up does not change any test, runner or production source. Later automatic checks must still be read on their own SHA in [PR #148 Checks](https://github.com/Wassel-CMPS271/Wassel/pull/148/checks); no queued job is represented as a pass. All native failure behavior and coverage floors are retained.

For the prior source **45d33ee**, normal [PR CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46137175641), [push CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46137175642) and [real Driver E2E](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46137175626) are already green. These are dated baseline results, not new-source browser execution claims. The browser scenario uses real authentication/2FA and business APIs; device GPS is simulated. Physical-device GPS and the full cross-tab matrix are outside this Driver acceptance slice.

## Reproduction

From `frontend/`:

```sh
npm test -- 'src/app/(driver)/driver/driver.independent.test.tsx' \
  'src/app/(driver)/driver/confirmation-client.independent.test.tsx' \
  'src/app/(driver)/driver/maps-call.independent.test.tsx' \
  'src/app/(driver)/driver/authorization.independent.test.tsx' \
  'src/app/(driver)/driver/real-endpoint.independent.test.tsx' \
  src/lib/api/runs.independent.test.ts
npm run lint
npm run build
```

The full regression command is `npm run test:coverage`. CI executes the real browser scenario through `node e2e/review-driver-integrated.mjs`, against its disposable PostgreSQL/Flyway stack. Historical local paths/logs are not needed to review or reproduce these checks.

All six requested revisions are implemented. The PR remains open for **Majd's re-review**, with current-head CI authoritative and his formal approval still outstanding. No Jira state, Draft state, teammate branch or merge policy was changed.
