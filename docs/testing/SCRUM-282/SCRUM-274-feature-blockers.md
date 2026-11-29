# Separate feature follow-up — SCRUM-301 and Head lateness

Updated 29 November 2026 after [Majd's 28 November review](https://github.com/Wassel-CMPS271/Wassel/pull/151#pullrequestreview-6099819615) and [follow-up comment](https://github.com/Wassel-CMPS271/Wassel/pull/151#issuecomment-7244864376). This document records feature-owner scope; it is not an approval gate for the independent tests in PR #151.

## SCRUM-301 — not-started runs and pre-start reassignment

Live Jira verification: [SCRUM-301](https://majdhalabi.atlassian.net/browse/SCRUM-301) is **To Do**, assigned to **Majd Al Halabi**. No Jira state was changed. Its requirements are separate from this test PR:

- Show today's authorized `NOT_STARTED` runs with a clear "Not started" label, no fabricated GPS/live estimate, and a usable Reassign action. Continue to hide finished runs.
- Support reassignment before and during a run, retaining the real seen-driver guard, confirmation counts, history and authorization. Verify the old driver's access becomes 404, a stale seen-driver request is 409, wrong roles are 403, and signed-out requests are 401.
- Verify phone-width layout at 360px. Wassim's independent unit/component and real-backend browser verification follows the feature implementation; the existing address/replay scenarios are not claimed as live-control reassignment coverage.

PR #151 already checks the available active-run view, real client request/receipt/history and status propagation. It does not implement or claim completion of SCRUM-301. Majd explicitly requested that the separate feature follow-up not hold #151.

## Head lateness — product/backend decision required

Head lateness is **excluded from SCRUM-301** pending a product decision: define an authorized server contract with the backend owners (Moustafa/Hashem), or track the agreed requirement under SCRUM-77. Current `serverLateFlag` is null. GPS freshness, planned/live time differences and parent LATE Inbox events must not be substituted for a Head lateness API. No production field or passing acceptance result is invented here.

## Preserved earlier investigation

The [previous feature-gap report](history/SCRUM-274-through-2026-11-28.md) is retained as dated evidence. Its former instruction to hold PR #151 is superseded by Majd's recorded scope split above. Current test and CI evidence is in [the SCRUM-282 report](SCRUM-282-test-report.md).
