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
pass. A current-source disposable uncovered-probe job is available separately;
its native result is recorded below only after execution.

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
The historical1217.2911ms burst failure is retained until a new actual result
supersedes it; prepared46.25RPS pacing remains unbenchmarked.

**Local verification executed:**139/139 lightweight controls (135general +4ESM),
zero failures/skips. JavaScript syntax and workflow YAML parse checks pass.
Current-source native/runtime CI results are pending execution; no acceptance
success is inferred from these synthetic controls.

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
