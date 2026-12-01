// Platform health numbers for the admin (SCRUM-306), written from docs/contracts/admin-metrics.md.
//
//   GET /api/admin/metrics  -> PlatformMetrics (ADMIN only; the numbers live in memory and restart from zero)
//
// Moments are ISO-8601 UTC. A rate or p95 is null while there is nothing to work it out from.

import { request } from "./client";

export interface PlatformMetrics {
  since: string; // when the backend started counting
  resetsOnRestart: true; // the contract says always true; checked, because the screen tells the admin so
  requests: {
    total: number;
    serverErrors: number;
    errorRate: number | null;
    tooManyRequests: number;
    p95Millis: number | null;
    latencySample: number;
  };
  signIns: { failed: number; lockouts: number };
  notifications: { sent: number; failed: number; successRate: number | null };
}

// Counts are whole numbers from zero, p95 is whole milliseconds, a rate is a share from 0 to 1 (contract).
const isCount = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const isRate = (value: unknown): value is number => typeof value === "number" && value >= 0 && value <= 1;
const isNullOr = (check: (value: unknown) => boolean) => (value: unknown) => value === null || check(value);
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

// The answer is checked for every field the screen reads, so a malformed body (or a value that cannot be, such as a
// negative count or a rate above 1) is an error here (the screen's "try again") and never a NaN or "-50%" on screen.
function isMetrics(body: unknown): body is PlatformMetrics {
  if (!isObject(body)) return false;
  const { since, resetsOnRestart, requests, signIns, notifications } = body;
  return (
    typeof since === "string" && Number.isFinite(Date.parse(since)) && resetsOnRestart === true &&
    isObject(requests) &&
    [requests.total, requests.serverErrors, requests.tooManyRequests, requests.latencySample].every(isCount) &&
    isNullOr(isRate)(requests.errorRate) && isNullOr(isCount)(requests.p95Millis) &&
    isObject(signIns) && isCount(signIns.failed) && isCount(signIns.lockouts) &&
    isObject(notifications) &&
    isCount(notifications.sent) && isCount(notifications.failed) && isNullOr(isRate)(notifications.successRate)
  );
}

// Without a limit a request that never answers would freeze the screen's Refresh; the abort rejects like any network
// failure, which the screen already shows as "try again".
const TIMEOUT_MS = 15_000;

export async function getPlatformMetrics(): Promise<PlatformMetrics> {
  const body = await request<unknown>("/api/admin/metrics", { timeoutMs: TIMEOUT_MS });
  if (!isMetrics(body)) throw new Error("The platform metrics answer has an unexpected shape");
  return body;
}
