// Tests for the admin platform metrics module (SCRUM-306), from docs/contracts/admin-metrics.md. fetch is stubbed at
// the network boundary and the success body is the contract's own sample.

import { afterEach, describe, expect, it, vi } from "vitest";
import sample from "../../../../docs/contracts/samples/admin-metrics/metrics.json";
import { getPlatformMetrics } from "./adminMetrics";
import { ApiError } from "./errors";

function mockFetchOnce(ok: boolean, status: number, body?: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, status, json: () => Promise.resolve(body) });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getPlatformMetrics", () => {
  it("returns the contract sample unchanged and sends the session cookie", async () => {
    const fetchMock = mockFetchOnce(true, 200, sample);

    expect(await getPlatformMetrics()).toEqual(sample);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8080/api/admin/metrics",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("accepts a backend that has answered nothing yet (null rates, zero counts)", async () => {
    const empty = {
      ...sample,
      requests: { ...sample.requests, total: 0, serverErrors: 0, errorRate: null, p95Millis: null, latencySample: 0 },
      notifications: { sent: 0, failed: 0, successRate: null },
    };
    mockFetchOnce(true, 200, empty);

    expect(await getPlatformMetrics()).toEqual(empty);
  });

  // The body goes through JSON below, which drops the undefined keys the way a real response would.
  it.each<[string, unknown]>([
    ["null", null],
    ["an array", []],
    ["no requests group", { ...sample, requests: undefined }],
    ["no notifications group", { ...sample, notifications: undefined }],
    ["a null signIns group", { ...sample, signIns: null }],
    ["a string total", { ...sample, requests: { ...sample.requests, total: "1250" } }],
    ["a string errorRate", { ...sample, requests: { ...sample.requests, errorRate: "0.004" } }],
    ["a missing p95Millis (undefined is not null)", { ...sample, requests: { ...sample.requests, p95Millis: undefined } }],
    ["a missing successRate (undefined is not null)", { ...sample, notifications: { ...sample.notifications, successRate: undefined } }],
    ["a NaN count", { ...sample, signIns: { ...sample.signIns, failed: Number.NaN } }],
    ["no since", { ...sample, since: undefined }],
    ["a since that is not a date", { ...sample, since: "not a date" }],
    ["resetsOnRestart that is not true", { ...sample, resetsOnRestart: false }],
    ["no resetsOnRestart", { ...sample, resetsOnRestart: undefined }],
    ["a negative count", { ...sample, requests: { ...sample.requests, total: -1 } }],
    ["a fractional count", { ...sample, signIns: { ...sample.signIns, failed: 1.5 } }],
    ["a negative p95", { ...sample, requests: { ...sample.requests, p95Millis: -5 } }],
    ["an errorRate above 1", { ...sample, requests: { ...sample.requests, errorRate: 1.5 } }],
    ["a negative errorRate", { ...sample, requests: { ...sample.requests, errorRate: -0.1 } }],
    ["a successRate above 1", { ...sample, notifications: { ...sample.notifications, successRate: 2 } }],
  ])("rejects %s as an unexpected shape, not as an ApiError", async (_name, body) => {
    mockFetchOnce(true, 200, JSON.parse(JSON.stringify(body)));

    const failure = await getPlatformMetrics().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(ApiError);
  });

  it("gives up on a request that never answers after 15 seconds, as a plain failure the screen can retry", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise((_resolve, reject) =>
              init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError"))),
            ),
        ),
      );
      let settled = false;
      const failure = getPlatformMetrics().catch((error: unknown) => error);
      void failure.then(() => (settled = true));

      await vi.advanceTimersByTimeAsync(14_999);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(await failure).toEqual(expect.objectContaining({ name: "AbortError" }));
      expect(await failure).not.toBeInstanceOf(ApiError);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([401, 403, 429, 500])("passes a %i through as an ApiError with that status", async (status) => {
    mockFetchOnce(false, status, {});

    await expect(getPlatformMetrics()).rejects.toEqual(expect.objectContaining({ status }));
  });
});
