# SCRUM-295 — health fix and owner evidence review

Updated 2 December 2026, Asia/Beirut. PR183 remains Draft. Jira remains In Review;
no status transition or PR merge was performed. This report supersedes the
remaining-action wording in the 1 December report; all original results remain.

## Integration and preservation

Merged accepted develop `7ae1fd9` into the existing
`test/SCRUM-295-independent-s5-checks` branch in merge `2271f96`. This includes
merged [PR212](https://github.com/Wassel-CMPS271/Wassel/pull/212), merge `edb0531`.
The only manual conflict was `docs/quality/README.md`: retained every recovered
coverage reading, frozen baseline,94.72% backend floor and develop's logging
demo-checklist link. Automatic merging preserves both our exact date-bound waits
and the owner's new wait for the transport table. No tests/assertions were removed.
No runtime production implementation differs from accepted develop.

## Hashem's latest comment

Reviewed [comment7315528634](https://github.com/Wassel-CMPS271/Wassel/pull/183#issuecomment-7315528634)
in full. The following are owner-reported results, not independent executions:

| Claimed experiment | Owner-reported result | Independent evidence available |
|---|---|---|
|100 real sign-ins/min,800ms fake mail,1CPU/1GiB | Password p50/p95924/963ms; whole p95981ms | Comment only; raw summary/source/command not attached |
| Same burst,0ms fake mail | Password p50/p95114/135ms; whole p95158ms | Comment only; no raw summary attached |
| Full10min/300-user replay with test-only raised email cap | Steady p9566ms, zero5xx, zero failed sign-ins, every check passed; prior code45ms | Comment only; exact source, achieved RPS, cap value and raw summary not attached |

**Corrected interpretation of latency:** `loadtest/README.md`, `loadtest/load.js`
and the SCRUM293 report document3s for the password phase and whole sign-in,
with1s for steady traffic and code verification. The report explicitly identifies
the3s sign-in exception as the author's choice; Jira SCRUM293 still says p95<1s
without that exception. Our saved1003.0556792ms password and1024.06594345ms whole
sign-in measurements **pass the documented3s phase limits** and **fail the stricter
1s limits**. That runner-specific exceedance alone does not establish a production
code regression. The previous blanket request for an auth-code fix is withdrawn.
No existing strict/native threshold was relaxed, deleted or relabelled. A final
school-acceptance claim needs either a documented acceptance decision about the
exception or measured evidence meeting the literal Jira criterion. Both verdicts
must stay visible; a new run must not erase an earlier measured failure.

**Corrected interpretation of quotas:** Hashem confirms the provider limit is300
emails/day and the production split120auth +150notifications =270 is deliberate.
The replay's300 setup logins +100 burst sends are artificial test setup. Raising
the cap only on a fresh, network-isolated stack that uses fake mail is a legitimate
test configuration when explicitly recorded; it is not a request to raise the
production cap. Our default-mode preflight still accurately rejects400 sends
against120. It is a default-configuration observation, not by itself a production
defect or a reason to reject a transparently configured isolated replay. No cap was
changed in this continuation, and no cap-raised result is described as defaults.

## Health verification

PR212 permits only `HEAD /actuator/health` in addition to existing GET access.
Independent checks now cover public HEAD200 with an empty body, private HEAD
targets, and continued POST/OPTIONS denial, while preserving all role, metrics,
GET-health and information-disclosure assertions.

Bounded public reads at **13:00:57–13:00:59 Beirut on2December** actually returned:

| Request | Result |
|---|---|
| GET backend `/actuator/health` |200, `UP`, only `groups`/`status`; public liveness/readiness names |
| HEAD backend `/actuator/health` |200, zero response-body bytes |
| OPTIONS backend `/actuator/health` |401 |
| HEAD backend `/actuator/env` |401, empty body |
| HEAD backend `/actuator/health/db` |401, empty body |
| HEAD frontend root |200 |

**The previous GET200/HEAD401 defect is resolved in both merged code and the
observed live deployment.** No additional health implementation fix is requested.
No service was stopped, no login used and no live load or write request sent.

Local verifier controls after correction: **145/145 passed** (141general +4ESM),
zero failures/skips. The independent black-box metrics verifier now executes10checks
instead of7; added negative controls detect the old HEAD401, redirected health,
opened actuator HEAD path, opened OPTIONS method and leaked HEAD body. The real
PostgreSQL criteria add2health tests; disposable real HTTP verification adds3checks.
Those current-source results are recorded after their actual CI execution, not
inferred from synthetic controls. Syntax, YAML, policy and diff checks pass.

**Actual execution after correction:** [PostgreSQL/Flyway criteria on `c609717`](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46868367508)
pass **19/19**, zero failures/errors/skips (8request/counter +6security/health
+5notification/delivery). [Isolated real HTTP checks on `18695a7`](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46867735468)
pass **13/13**: real four-role password/2FA, HEAD/public-health/privacy, prefix
and exact counter deltas, actual backend restart/reset with the same valid session.
Observed private down-to-up interval23,263ms; stack cleanup passed. The runtime
and health-verifier files are byte-identical in `c609717`; source SHAs are kept
explicit rather than claiming a different commit was executed. The sanitized
artifact15597460422 was downloaded and its SHA256 matched GitHub metadata.
Normal full frontend/Maven/browser [push CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46868367465)
and [PR CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46868381098)
were running at this report update; their live results and subsequent documentation
head's results are at PR Checks. No unexecuted suite is called passed here.

The first PostgreSQL run on `18695a7` executed19criteria: **18passed/1failed**,
zero errors/skips ([run46867670254](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46867670254)).
The failure was our new expectation that an authenticated HEAD of `/actuator`
returns404; actual200 is the normal protected discovery index. [Spring documents
this index](https://docs.spring.io/spring-boot/reference/actuator/endpoints.html#actuator.endpoints.hypermedia).
Corrected only that new expectation: anonymous requests still require401,
non-health endpoint requests by ADMIN still require404, and authenticated
discovery must contain only `_links` advertising self/health/health-path. A new
negative control rejects discovery of another endpoint. The original failure is
preserved here; no existing functional/privacy assertion or runtime code changed.

## Monitoring evidence still missing

The public feed currently lists two successful monitors, IDs804836042(backend)
and804836043(frontend). Both target `url` fields are null, and method, interval
and alert contacts are absent. A successful feed proves neither the exact health
path nor the configured contacts. GET and HEAD now both work, so the old method
compatibility failure is closed; configuration evidence is still required.

**Mohamad:** provide a redacted settings screenshot/export for both real IDs:
complete URL (backend must target `/actuator/health`), HTTP method, finest selected
free-plan interval, enabled email/Discord contacts, start time and incident/deploy
history. Webhook secrets and private account tokens must stay redacted. Link the
real monitor IDs to the documented public page; do not substitute the deleted
temporary monitor. Existing SCRUM304 email/Discord DOWN+UP receipts and616seconds
provider-counted outage are retained; they need not be recreated. The earlier
305second false incident stays counted. No new external outage is requested.

## Load evidence still missing

**Hashem/Mohamad:** attach sanitized machine-readable summaries for the claimed
current-source800ms/0ms bursts and full replay. Supply exact candidate/script SHAs,
commands/k6 version, dates, machine and container limits, mail delay, actual fixture
cap value, dataset validation, zero real-mail/road-API traffic and cleanup outcome.
Remove `setup_data`, cookies, tokens, codes and mail contents before attachment.
For the full replay include observed260parents/40drivers, actual600second steady
duration, backend-only steady request count/rate,100 burst arrivals and successful
password/2FA pairs, per-phase/whole-sign-in p95, explicit5xx count, failed requests,
failed sign-ins, checks and all native threshold verdicts. Preserve failed attempts
and their host conditions rather than attributing them to code without evidence.

The unmodified owner script estimates about60RPS; SCRUM293 requests40–50. Neither
a green original threshold nor a reported66ms p95 proves that workload band. Our
additional pacing/measurement adapter remains available but unbenchmarked; it
does not drop original business requests. Audit the supplied raw measurements
against both documented script limits and the agreed ticket criteria, then run
only any still-missing isolated verification. No expensive full load/pool run was
repeated during this health-focused update.

## Current decision

Health integration and all merge conflicts are resolved. Coverage policy and
prior native rejection proofs remain preserved. Completion is still awaiting the
specific raw load evidence/acceptance reconciliation and real monitor settings
above, followed by independent review. Keep PR183 Draft; do not mark SCRUM295 Done.
See [current evidence](evidence/2026-12-02-health-and-owner-review.json) and
[PR Checks](https://github.com/Wassel-CMPS271/Wassel/pull/183/checks) for current CI.
