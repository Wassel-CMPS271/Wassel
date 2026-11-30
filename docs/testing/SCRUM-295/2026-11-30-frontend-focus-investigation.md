# SCRUM-295 — exact frontend failure on 3d6a6e8

Independent investigation, **30 November 2026**. PR #183 remains Draft. Metrics are already independently green **17/17**; no metrics/load test was repeated in this investigation. This report identifies the final-head frontend failure separately from the earlier routing drag failure.

## Exact failed job and matching passing job

The [push frontend-build job 141920135689](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46439424953/job/141920135689) on **3d6a6e8bbf844d60398a1dcf70d1c163951c5d19** failed at **Test**:

- File: `frontend/src/app/(head-of-transport)/head-of-transport/students/page.test.tsx:479`.
- Case: **keeps the roster working, announces the failure and offers a retry when routes fail**.
- Error: `expect(element).toHaveFocus()` expected the Route `<select>`; actual focus was on `<body>`.
- Totals: **2,139 passed / 1 failed**, 1 existing expected failure, 5 existing skips; 128 passing files and 1 failing file (2,146 cases).

The [PR frontend-build job 141920371431](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46439436524/job/141920371431) passed **2,140**, with the same expected failure/skips; lint/build passed. It checked out synthetic merge **d7e648cd1f69a028aafa78ca603c50072c549b81**. Its complete Git tree **e862898fcb5bb6e1936f219e66459018054a62da** is identical to the failing push head's tree. Different frontend source cannot explain this push-versus-PR result.

The earlier **dc9bfbc** push failure concerned `routes/[routeId]/page.test.tsx:311` and a drag pickup announcement. That is separate retained evidence in [the integrated report](2026-11-30-integrated-verification.md); it must not be confused with this **students filter focus** failure.

## Reproduction and develop comparison

Executed only bounded unit/component checks in the real SCRUM-295 Git worktree, plus a separate detached Git worktree at latest develop **adab091ba6785ee89e838721f2eea1718a08d1ef**. No working repository was replaced with a ZIP. The entire frontend subtree is identical on PR #183 and develop: **67638b13d901747d9f404fc4e414e94b91bd0ece**. The failing file's Git blob is **c67667e7dbbff1cf15d661f4c7d1e2508b3ce1d1**. Its assertion and the component's focus effect both originate in Majd's **ce03dee9**, 19 October, before this Sprint 5 verification work.

| Executed check | Actual result |
| --- | --- |
| Original exact PR test, `--repeats=24`, unchanged source/assertion | **Failed at the same focus assertion**, exit 1 |
| Same test in clean latest-develop Git worktree, same repeat configuration | **Passed**; intermittent timing does not occur in every run |
| Read-only observational run | **Original failure retained/rethrown**; two observations had BODY focus at the failed assertion, then observed the required select focus after approximately **91.74ms and 66.89ms** |
| Proposed one-line async wait, temporary in-memory test-only transform, repeated case | **Passed**, exit 0, same 24-repetition setting |
| Same proposed wait, complete students-page file | **54 passed, 0 failed, 1 existing skip**, exit 0 |

The selected-case commands filter unrelated tests at execution time; they add no source skips. Full-file validation retains the original single skip. No `.fails`, test retry, timeout increase, skipped failure, changed production module or relaxed condition was used. Temporary observer/candidate configs and raw logs remain ignored outside the worktree source; **the proposed fix is not applied to the repository**. Both original files remain byte-identical to develop.

## Root cause and classification

The test waits only for the select's **enabled state**, then immediately asserts focus. `StudentFilters.tsx:70–75` moves focus later in a React `useEffect` when route status changes from `retrying` to `ready`. DOM enabled state can be visible before that passive effect has focused the select.

The observational transform kept the original assertion, caught only its failure, waited to observe the same focus condition, logged the result, and **always rethrew the original error**. Both observed failures recovered focus without any production change. Recorded durations include polling overhead and are not exact focus-event timestamps. This establishes the scheduling race rather than merely guessing from a green rerun.

**Conclusion: an existing flaky test synchronization defect shared with develop, not a SCRUM-295 regression.** No persistent loss of production focus was demonstrated. Passing the clean baseline run does not contradict this: identical code can pass or fail depending on when the immediate assertion executes. A passing CI rerun alone would not repair the race.

## Smallest safe fix and owner

**Owner: Majd Al Halabi**, the Head frontend/test owner (confirmed by git blame and SCRUM-287 assignment). No production-code change is needed for this observed failure. Preserve every existing check and replace only the immediate assertion:

```diff
   await waitFor(() => expect(screen.getByLabelText("Route")).toBeEnabled());
-  expect(screen.getByLabelText("Route")).toHaveFocus();
+  await waitFor(() => expect(screen.getByLabelText("Route")).toHaveFocus());
```

This still requires the **actual Route select to receive focus**, within the existing async-test limit; a select that never receives focus still fails. It does not substitute enabled state for focus or add a blind sleep. The in-memory validation above exercised this exact proposal, not a changed assertion or a mocked production effect.

**Next action:** Majd applies this one-line test-only correction on his own branch, runs the repeated exact case and full students suite, then obtains green push and PR frontend CI. This investigation does not modify his production or test files, submit a review, merge a PR, or change Jira status. SCRUM-295 remains Draft for the other [documented acceptance dependencies](2026-11-30-integrated-verification.md).

Original-case reproduction from `frontend/` (the race is intermittent):

```powershell
npm test -- 'src/app/(head-of-transport)/head-of-transport/students/page.test.tsx' -t 'keeps the roster working, announces the failure and offers a retry when routes fail' --repeats=24 --maxWorkers=1 --cache=false --fsModuleCache=false --configLoader=native
```

[Sanitized evidence](evidence/2026-11-30-frontend-focus-investigation.json) records exact source/tree hashes, results, observations and proposal scope. No expensive load, native coverage control, or full 2,146-case local regression was repeated. Earlier failures and reports remain preserved.
