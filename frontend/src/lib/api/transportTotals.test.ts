// SCRUM-277: the admin's CSV download, reusing the head of transportation's own export endpoint
// (docs/contracts/transport-totals.md "The export") exactly as adminAttendance.ts reuses the attendance
// endpoints. requestFile() is used instead of request() because the success body is a CSV, not JSON.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, ApiValidationError } from "./errors";
import { exportTransportTotals } from "./transportTotals";

const CSV = readFileSync(
  join(__dirname, "../../../../docs/contracts/samples/transport-totals/transport-totals.csv"),
  "utf-8",
);

afterEach(() => vi.unstubAllGlobals());

function replyCsv(disposition?: string, status = 200) {
  const headers = new Headers({ "Content-Type": "text/csv" });
  if (disposition !== undefined) headers.set("Content-Disposition", disposition);
  const fetcher = vi.fn().mockResolvedValue(new Response(CSV, { status, headers }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

function replyError(status: number, body: unknown = { detail: "No." }) {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

describe("exportTransportTotals", () => {
  const from = "2026-11-03", to = "2026-11-05";

  it("calls the head of transportation's own export URL with the range", async () => {
    const fetcher = replyCsv('attachment; filename="wassel-transport-2026-11-03_2026-11-05.csv"');

    await exportTransportTotals({ from, to });

    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining(`/api/head-of-transport/transport-totals/export?from=${from}&to=${to}`),
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("resolves with the CSV body and the server's file name", async () => {
    replyCsv('attachment; filename="wassel-transport-2026-11-03_2026-11-05.csv"');

    const file = await exportTransportTotals({ from, to });

    expect(await file.blob.text()).toBe(CSV);
    expect(file.fileName).toBe("wassel-transport-2026-11-03_2026-11-05.csv");
  });

  it("falls back to the contract's own file name when Content-Disposition can't be read", async () => {
    replyCsv(); // no header, as CORS gives it cross-origin in local development

    const file = await exportTransportTotals({ from, to });

    expect(file.fileName).toBe(`wassel-transport-${from}_${to}.csv`);
  });

  it.each([
    { from: "2026-11-05", to: "2026-11-03" },
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "", to: "2026-11-01" },
  ])("rejects an invalid range %j without a network request", async (range) => {
    const fetcher = replyCsv();

    await expect(exportTransportTotals(range)).rejects.toThrow("Invalid attendance date range");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a range longer than 62 days", async () => {
    const fetcher = replyCsv();

    await expect(exportTransportTotals({ from: "2026-01-01", to: "2026-03-10" })).rejects.toThrow(
      "Invalid attendance date range",
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("surfaces the server's own 400 on the range", async () => {
    replyError(400, { detail: "Validation failed", errors: { to: "message" } });

    await expect(exportTransportTotals({ from: "2026-01-01", to: "2026-01-02" })).rejects.toBeInstanceOf(
      ApiValidationError,
    );
  });

  // Negative control: a 403 (the admin's real status today, until Hashem's PR merges) must reject even
  // though a stubbed body could easily be mistaken for a plain failure with no file to hand back.
  it("rejects a refused role and returns no file", async () => {
    replyError(403);

    const pending = exportTransportTotals({ from, to });

    await expect(pending).rejects.toBeInstanceOf(ApiError);
    await expect(pending).rejects.toMatchObject({ status: 403 });
  });

  it("rejects 401 and 429 the same way as every other call", async () => {
    replyError(401, {});
    await expect(exportTransportTotals({ from, to })).rejects.toMatchObject({ status: 401 });

    replyError(429, { detail: "Slow down" });
    await expect(exportTransportTotals({ from, to })).rejects.toMatchObject({ status: 429 });
  });

  it("rejects as a plain network failure when fetch itself fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(exportTransportTotals({ from, to })).rejects.toThrow("Failed to fetch");
  });

  // A CSV for a whole range can take longer than a plain JSON read, so this passes requestFile() a
  // timeout rather than waiting on a stalled request forever (client.test.ts's "requestFile timeoutMs"
  // covers requestFile() itself; this just confirms the 30s value actually reaches it).
  it("aborts and rejects after 30s on a stalled request", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });
    vi.stubGlobal("fetch", fetcher);

    const pending = exportTransportTotals({ from, to });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(30_000);

    await assertion;
    expect(fetcher).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal: expect.any(AbortSignal) }));
    vi.useRealTimers();
  });
});
