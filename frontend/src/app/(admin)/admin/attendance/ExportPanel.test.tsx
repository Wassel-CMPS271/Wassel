// SCRUM-277 review follow-up: ExportPanel's own behaviour, unit-tested directly (a given `range` prop,
// never a date field of its own) rather than through the whole AttendancePage, since fake timers (the
// delayed revoke, the export's own timeout) are simpler to drive against this component alone. fetch is
// stubbed at the network boundary; ExportPanel and lib/api/{transportTotals,client} are real.

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExportPanel } from "./ExportPanel";

const RANGE = { from: "2026-10-27", to: "2026-11-02" };

function csvResponse(disposition = 'attachment; filename="wassel-transport-x.csv"') {
  return new Response("date,runs\r\n2026-10-27,1\r\n", {
    status: 200,
    headers: { "Content-Type": "text/csv", "Content-Disposition": disposition },
  });
}

// Mirrors client.test.ts's own fetch-that-respects-abort: a real fetch rejects with a DOMException named
// "AbortError" once its signal aborts, so a stalled export behaves the same way here.
function fetchThatStalls() {
  return vi.fn((_url: string, init?: RequestInit) => {
    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("The operation was aborted.", "AbortError"));
      });
    });
  });
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  URL.createObjectURL = vi.fn(() => "blob:mock");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("applied-range label", () => {
  it("shows the given range under the Download button", () => {
    render(<ExportPanel range={RANGE} disabled={false} />);

    expect(screen.getByText("Downloads 2026-10-27 to 2026-11-02")).toBeInTheDocument();
  });

  it("updates only when the range prop itself changes, never on its own", () => {
    const { rerender } = render(<ExportPanel range={RANGE} disabled={false} />);
    expect(screen.getByText("Downloads 2026-10-27 to 2026-11-02")).toBeInTheDocument();

    // The caller only passes a new range after its own Apply; a half-typed draft date never reaches here,
    // so re-rendering with the same range must leave the label exactly as it was.
    rerender(<ExportPanel range={RANGE} disabled={false} />);
    expect(screen.getByText("Downloads 2026-10-27 to 2026-11-02")).toBeInTheDocument();

    rerender(<ExportPanel range={{ from: "2026-11-03", to: "2026-11-05" }} disabled={false} />);
    expect(screen.getByText("Downloads 2026-11-03 to 2026-11-05")).toBeInTheDocument();
  });
});

describe("object URL revoke delay", () => {
  it("does not revoke right after the click, and revokes once 10s pass", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(csvResponse()));

    render(<ExportPanel range={RANGE} disabled={false} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
      await vi.advanceTimersByTimeAsync(0);
    });

    expect(screen.getByText("Downloaded wassel-transport-x.csv")).toBeInTheDocument();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_999);
    });
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:mock");
  });
});

describe("export timeout", () => {
  it("shows the generic retry once the request stalls past 30s", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchThatStalls());

    render(<ExportPanel range={RANGE} disabled={false} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't download the file. Please try again.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
