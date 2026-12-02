# Test coverage (SCRUM-292)

Two numbers, published on every CI run and protected by a floor that never goes down.

## Definitions

| Number | What it is | Where it comes from |
|---|---|---|
| Backend line coverage | Lines run by the tests divided by all lines, over the whole backend | JaCoCo, `backend/target/site/jacoco/` (HTML and `jacoco.csv`) |
| Front-end line coverage | Lines run by the tests divided by all lines, over `frontend/src` (test files and `src/test-support/` left out) | Vitest with v8, `frontend/coverage/` (HTML and `coverage-summary.json`) |

Both are **line** coverage, so the two can be compared and are read the same way. Neither says the tests are good,
only which lines they run.

## Where to read them

- **Every CI run:** open the run, then Summary. `backend-build` and `frontend-build` each print their number
  ("Backend line coverage: ...", "Front-end line coverage: ..."). The full HTML reports are the `backend-coverage` and
  `frontend-coverage` artifacts of the same run.
- **Locally:** `./mvnw verify` in `backend/` (needs Docker), `npm run test:coverage` in `frontend/`.

## The floor

| | Reading on Day 1 (2026-11-22) | Floor (two points below) | Where it is set |
|---|---|---|---|
| Backend | 96.72% (3331 of 3444 lines) | 94.72% | `backend/pom.xml`, the `check` execution of the JaCoCo plugin |
| Front end | 88.58% (3763 of 4248 lines) | 86.6% | `frontend/vitest.config.mts`, `coverage.thresholds.lines` |

- Below the floor, `mvn verify` (backend) or `npm run test:coverage` (front end) fails, and so does the CI job, so the
  PR cannot merge.
- **The floor is never lowered.** If a change drops coverage, add the tests; do not edit the number. Raising it is
  allowed: change the value in the file above and add the new reading here in the same PR.
- New and changed code should be covered at 80% or better; that is checked in the PR, not by the floor.

## Daily readings

SCRUM-295 corrected the backend floor from 94.70% to **94.72%** on 1 December 2026:
96.72 minus two percentage points is 94.72, not 94.7. The raw Day 1 ratio is
96.718931475%; rounding its minus-two minimum upward to two decimals also gives
94.72%. JaCoCo now uses `0.9472`. The frozen Day 1 counters and frontend floor
**86.6%** are unchanged. This raises the gate; it does not relax coverage.
Historical rows below retain the floors that actually applied to their runs.
`scripts/scrum295-project-policy.mjs` checks the native settings against the frozen
policy and documentation in CI; synthetic controls are separate from native
coverage-regression experiments.

Add one row a day from the CI run on `develop` (Summary page), and the floor in force that day.

| Date | Backend | Front end | Note |
|---|---|---|---|
| 2026-11-22 | 96.72% | 88.58% | Day 1 reading, measured locally on `develop` (`dec60bc`) before the floor was added |
| 2026-11-23 | 96.7180% (3330/3443) | 90.0934% (4438/4926) | [CI 45239996621](https://github.com/Wassel-CMPS271/Wassel/actions/runs/45239996621), develop `c23bbea`; floors94.7% /86.6% |
| 2026-11-24 | 96.7334% (3672/3796) | 92.0268% (4663/5067) | [CI 45356962286](https://github.com/Wassel-CMPS271/Wassel/actions/runs/45356962286), develop `35600e5`; floors94.7% /86.6% |
| 2026-11-25 | 96.7334% (3672/3796) | 92.0268% (4663/5067) | [CI 45558021470](https://github.com/Wassel-CMPS271/Wassel/actions/runs/45558021470), develop `e762cad`; floors94.7% /86.6% |
| 2026-11-26 | 96.7334% (3672/3796) | 92.0268% (4663/5067) | [CI 45764500526](https://github.com/Wassel-CMPS271/Wassel/actions/runs/45764500526), develop `6d20edf`; floors94.7% /86.6% |
| 2026-11-28 | 96.6807% (3670/3796) | 92.0268% (4663/5067) | [CI 46134735375](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46134735375), develop `f29b72e`; floors94.7% /86.6% |
| 2026-11-29 | 96.7148% (3680/3805) | 92.0268% (4663/5067) | [CI 46307360123](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46307360123), develop `5ff02a4`; floors94.7% /86.6% |
| 2026-11-30 | 96.7734% (3749/3874) | 92.6185% (4906/5297) | [CI 46419649208](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46419649208), develop `adab091`; floors94.7% /86.6% |
| 2026-12-01 | 96.7209% (3805/3934) | 92.7364% (4992/5383) | [CI 46599864242](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46599864242), develop `8b2ce62`; floors94.7% /86.6% |
| 2026-12-01 | 96.75% | 92.73% | CI run [46591794939](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46591794939) on `develop` (`9b473fe`); floors 94.7% and 86.6% (SCRUM-303) |

The recovered rows use actual report counters (percentage shown to four decimals),
not estimates or the floor. All16 downloaded ZIP digests matched GitHub's artifact
metadata; IDs, source SHAs and full ratios are in the
[independent evidence](../testing/SCRUM-295/evidence/2026-12-01-daily-coverage.json).
The previous SCRUM-303 1December reading remains for history; the latest successful
develop push is listed separately. There was **no develop push CI on27November**,
so no historical reading is invented for that date. This closes recoverable daily
documentation gaps; it does not certify an unmeasured date or replace native gates.

The logging and monitoring demo script for the final presentation is [demo-logging-checklist.md](demo-logging-checklist.md).
