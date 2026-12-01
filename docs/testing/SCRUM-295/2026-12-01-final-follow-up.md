# SCRUM-295 — completion follow-up, 1 December 2026

PR183 remains Draft; no merge or Jira transition is authorized by this report.
This continuation starts at `a9a4331`, with accepted develop `8b2ce62` already
merged. Earlier reports and failed measurements remain preserved.

## Coverage

Corrected the real native backend JaCoCo floor **0.947 →0.9472 (94.72%)**.
The frozen Day1 counters3331/3444 and displayed96.72% remain unchanged. Frontend
86.6% remains unchanged. No runtime implementation or existing functional test was
edited. A checked-in frozen policy and CI auditor reject lowered gates, doctored
baselines and documentation/configuration disagreements. Six new policy controls
pass. The current-source disposable uncovered-probe job also passed: all 2,062
tests ran with zero failures/errors (four existing gated skips), then JaCoCo
correctly rejected 77.11160624% coverage against the unchanged 94.72% floor.
Native Maven exit1 is required for this negative control; the verifier exited0.
See [run46623372337](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623372337).

Recovered **16 actual coverage artifacts across eight develop dates**. Every ZIP
matched its GitHub SHA256 digest. Added exact counters and source/run references
to the daily table; no develop push CI exists for27November, so no reading was
invented. Latest develop `8b2ce62`: backend **3805/3934=96.72089476%**;
frontend **4992/5383=92.73639235%**. These are measured readings, not estimates.
See [daily artifact evidence](evidence/2026-12-01-daily-coverage.json).

## Load and HTTP verification

The actual source default auth-email cap remains120. Full workload needs
260parents +40drivers +100new real2FA sign-ins = **400 sends**. Six new controls
validate a preflight that records BLOCKED and exits nonzero before k6 when the
remaining budget is insufficient. No quota override, cookie forgery or skipped2FA
is introduced. The source default is read from the selected candidate configuration,
and staging/container overrides are rejected before claiming unchanged quotas.

Added explicitly scoped CI triggers for the isolated100-sign-in burst and real
HTTP security/health/restart checks. They do not start the full10-minute workload
or gated connection-pool benchmark. Full replay still has strict p95<1000ms,
40–50 measured steady backendRPS,300observed users,600seconds and zero5xx gates.
Prepared46.25RPS full-workload pacing remains unbenchmarked. The new targeted
burst supersedes the historical1217.2911ms as the latest measurement, preserving
the original failed result in earlier reports.

**Local verification executed:**139/139 lightweight controls (135general +4ESM),
zero failures/skips. JavaScript syntax and workflow YAML parse checks pass.

## Executed current-source results

Candidate **`a6a332d147508d828b18c181e6f055c0b196c98b`** includes accepted
develop `8b2ce62`. Rechecked develop after testing: it is still the same commit.
All three numeric runtime artifacts were downloaded and SHA256-verified; results
and provenance are preserved in [sanitized evidence](evidence/2026-12-01-final-follow-up.json).

| Check | Actual result | Evidence |
|---|---|---|
| Independent controls | **139/139 passed**, zero failures/skips; local and push/PR CI | [audit CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623330369) |
| PostgreSQL metrics/security/delivery | **17/17 passed**, zero failures/errors/skips; Flyway18 migrations | [metrics CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623330272) |
| Real HTTP roles, password/2FA, prefix, health and restart | **10/10 passed**; actual down-to-up22,340ms, same valid session accepted after restart, all counters reset | [HTTP CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623371953) |
| Backend verify | **2,062 tests**, zero failures/errors, four existing gated skips; raised native floor passed | [PR CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623340948) |
| Frontend regression | **2,192 passed**, one existing expected failure, five existing skips; all134files pass; lint and production build pass | [push CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623330370), [PR CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623340948) |
| Native backend regression rejection | **Passed**: functional tests clean, coverage77.11160624%<94.72%, Maven exits1 specifically for native coverage | [coverage control](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623372337) |
| Real100-sign-in burst | **Failed strict latency**, native exit99; all100password/2FA pairs succeeded, zero5xx and failed sign-ins | [burst CI](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623372088) |
| Browser regressions | All executed authentication, absence, routing(success/failure/cleanup), Inbox, tracking, transport, address and integrated-driver workflows passed | Full run list in sanitized evidence |
| Parent independent acceptance workflow | Existing Draft gate skipped it; **not claimed as executed** | [workflow](https://github.com/Wassel-CMPS271/Wassel/actions/runs/46623340834) |

Burst measured password p95 **1,003.0556792ms**, verification p95 **25.2001549ms**,
and whole sign-in p95 **1,024.06594345ms**. Both password and whole-sign-in strict
`p(95)<1000` thresholds failed; original3s thresholds also remain and passed.
Last arrival was59,400ms,100iterations completed by60,292ms,100auth email rows.
Backend/PostgreSQL each used1CPU/1GiB, fake mail0.25CPU/128MiB with800ms delay,
internal network only; host4CPUs/~16.76GB RAM. Dataset1,000students/40buses/
800parents/40drivers/40routes and Flyway18 were actually checked. Cleanup passed.

**Exact load owner actions:** Hashem should profile the password/authentication
path on this resource cap: the password phase itself exceeds1s. Source inspection
confirms provider send remains synchronous after the transaction commits; the
measurement does not prove which internal operation accounts for the remaining
latency. Do not lower password security, shorten the800ms fake delay, raise CPUs
silently or replace the strict1s assertion with3s. Mohamad/Hashem must also settle
real provider/host capacity and an approved configuration supporting the400fresh
authentication sends plus the notification reserve. Only then run the prepared
full10-minute300-user replay and record measured40–50RPS, strict latency and
zero5xx. A cap5000 run without raw evidence cannot prove unchanged defaults.

No long school-load or gated pool experiment was repeated. The100-sign-in and
HTTP restart checks used separate disposable stacks, real frontend-independent
HTTP APIs and fake external providers; neither claims production capacity or
external alert coverage. No failing assertion was removed or waived.

## Health and monitoring

Shared public-health validation accepts only UP/DOWN plus optional unique Spring
liveness/readiness group names. Details/components/internal keys, malformed
statuses, nested groups and false healthy/outage claims remain rejected. Real
HTTP callers require200/UP; no production SecurityConfig change is introduced.

Merged SCRUM304 supplies real email and Discord DOWN/UP receipts and provider
incident07:53:14–08:03:30 Beirut (**616seconds**). The separate earlier false
HEAD401 incident305seconds stays counted:921seconds total. The temporary probe
used a HEAD-to-GET proxy targeting only `/actuator/health`; it was removed after
testing. This closes missing alert-receipt evidence, not actual live configuration.
Public real backend GET is200 while HEAD is401. Public status hides each live
monitor's completeURL/method/contact configuration.

**Remaining owner action:** Mohamad must supply redacted live frontend/backend
monitor targetURL, method, selected interval, enabled contacts and health-status
history. Hashem/Mohamad must reconcile backend HEAD401 with the actual monitor
method without exposing extra actuator data or silently ignoring downtime. The
temporary proxy cannot prove a live target is correct. No live outage is repeated.

## Completion decision

Coverage rounding is corrected in this PR; health false failures and recoverable
daily evidence are reconciled. Full school-load acceptance is still blocked by
default mail capacity and unmeasured strict workload performance; live monitoring
configuration remains unverified. SCRUM295 cannot be marked Done or the Draft
declared fully ready merely because ordinary CI passes. It needs the measured
remaining gates, independent review and eventual merge. No teammate branch or
runtime production implementation was modified.
