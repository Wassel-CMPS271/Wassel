import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import overview from "../../../../../../docs/contracts/samples/admin-transport-overview/overview.json";
import attendance from "../../../../../../docs/contracts/samples/attendance/hot-attendance.json";
import attendanceDeletedRoute from "../../../../../../docs/contracts/samples/attendance/hot-attendance-deleted-route.json";
import audit from "../../../../../../docs/contracts/samples/attendance/hot-attendance-audit.json";
import invalidRange from "../../../../../../docs/contracts/samples/attendance/invalid-range.json";
import AttendancePage from "./page";

// fetch is stubbed at the network boundary; the page and lib/api/{adminAttendance,adminTransport,transportTotals}
// are real. The server's "today" (overview.date) is 2026-11-02, so the default range is 2026-10-27..2026-11-02.
const TODAY = "2026-11-02";
const DEFAULT_FROM = "2026-10-27";

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status });
}

type Handler = (url: string) => { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;
const okOverview: Handler = () => ({ status: 200, body: overview });
const okAttendance: Handler = () => ({ status: 200, body: attendance });
const okAudit: Handler = () => ({ status: 200, body: audit });

function router(overrides: { overview?: Handler; attendance?: Handler; audit?: Handler; export?: (url: string) => Response } = {}) {
  const fetcher = vi.fn(async (url: string) => {
    if (url.includes("/transport-overview")) {
      const { status, body } = await (overrides.overview ?? okOverview)(url);
      return jsonResponse(status, body);
    }
    if (url.includes("/attendance/audit")) {
      const { status, body } = await (overrides.audit ?? okAudit)(url);
      return jsonResponse(status, body);
    }
    if (url.includes("/transport-totals/export")) {
      if (overrides.export) return overrides.export(url);
      return new Response("date,runs\r\n2026-10-27,1\r\n", {
        status: 200,
        headers: { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="wassel-transport-x.csv"' },
      });
    }
    if (url.includes("/attendance")) {
      const { status, body } = await (overrides.attendance ?? okAttendance)(url);
      return jsonResponse(status, body);
    }
    throw new Error("Unexpected URL in test: " + url);
  });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  // jsdom has no real Blob download machinery; ExportPanel's downloadBlob() only needs these to exist.
  URL.createObjectURL = vi.fn(() => "blob:mock");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

describe("loading the screen", () => {
  it("learns the server's today and defaults the range to the last 7 days", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    expect(screen.getByLabelText("From date")).toHaveValue(DEFAULT_FROM);
    expect(screen.getByLabelText("To date")).toHaveValue(TODAY);
    expect(screen.getByLabelText("From date")).toHaveAttribute("max", TODAY);
  });

  it("fills the route filter from the overview and shows the attendance rows", async () => {
    router();
    render(<AttendancePage />);

    const select = await screen.findByLabelText("Route");
    expect(within(select).getByRole("option", { name: "Hamra north" })).toBeInTheDocument();
    expect(within(select).getByRole("option", { name: "Verdun loop" })).toBeInTheDocument();
    expect(within(select).getByRole("option", { name: "All routes" })).toBeInTheDocument();

    expect((await screen.findAllByText("Rami Nasr")).length).toBeGreaterThan(0);
    expect(screen.getAllByRole("row")).toHaveLength(1 + attendance.items.length);
  });

  it("disables the route filter and explains why when the overview call fails", async () => {
    router({ overview: () => ({ status: 503, body: {} }) });
    render(<AttendancePage />);

    const select = await screen.findByLabelText("Route");
    expect(select).toBeDisabled();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load routes.");
    // The screen still works without the filter: the default range still resolves and attendance still loads.
    expect((await screen.findAllByText("Rami Nasr")).length).toBeGreaterThan(0);
  });

  it("shows a deleted route's name as Deleted route", async () => {
    router({ attendance: () => ({ status: 200, body: attendanceDeletedRoute }) });
    render(<AttendancePage />);

    expect(await screen.findAllByText("Deleted route")).not.toHaveLength(0);
  });

  it("disables the route filter and shows a hint when the overview has no routes (a holiday)", async () => {
    router({ overview: () => ({ status: 200, body: { ...overview, dayType: "HOLIDAY", runs: [] } }) });
    render(<AttendancePage />);

    const select = await screen.findByLabelText("Route");
    expect(select).toBeDisabled();
    expect(screen.getByText("No routes run today, so the route filter is unavailable.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("authorization", () => {
  it("tells a session that ended to sign in again, with no retry, on both tabs", async () => {
    router({ attendance: () => ({ status: 401, body: {} }), audit: () => ({ status: 401, body: {} }) });
    render(<AttendancePage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Your session has ended. Please sign in again.");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Audit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Your session has ended. Please sign in again.");
  });

  it("gives a refused role a generic message with no retry, on both tabs", async () => {
    router({ attendance: () => ({ status: 403, body: { detail: "Access denied" } }), audit: () => ({ status: 403, body: { detail: "Access denied" } }) });
    render(<AttendancePage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("You don't have access to attendance records.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Audit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("You don't have access to attendance records.");
  });

  it("says an unknown route can't be filtered on, and clears the filter", async () => {
    router();
    render(<AttendancePage />);
    const select = await screen.findByLabelText("Route");
    await settle();

    router({
      attendance: (url) => (url.includes("routeId=") ? { status: 404, body: { detail: "Route not found." } } : { status: 200, body: attendance }),
      audit: (url) => (url.includes("routeId=") ? { status: 404, body: { detail: "Route not found." } } : { status: 200, body: audit }),
    });
    fireEvent.change(select, { target: { value: overview.runs[0].route.id } });

    expect(await screen.findByRole("alert")).toHaveTextContent("That route no longer exists or isn't in your school.");
    const clearButton = screen.getByRole("button", { name: "Clear route filter" });
    expect(clearButton).toHaveStyle({ minHeight: "44px" });

    fireEvent.click(clearButton);
    expect((await screen.findAllByText("Rami Nasr")).length).toBeGreaterThan(0);
    expect(select).toHaveValue("");
  });
});

describe("invalid ranges", () => {
  async function renderReady() {
    const fetcher = router();
    render(<AttendancePage />);
    await screen.findByRole("table");
    return fetcher;
  }

  it("requires both dates and sends no request for a missing one", async () => {
    const fetcher = await renderReady();
    const calls = fetcher.mock.calls.length;

    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Show records" }));

    expect(await screen.findByText("Choose a valid end date.")).toBeInTheDocument();
    expect(screen.getByLabelText("To date")).toHaveAccessibleDescription("Choose a valid end date.");
    expect(fetcher.mock.calls.length).toBe(calls);
  });

  it("rejects from after to and sends no request", async () => {
    const fetcher = await renderReady();
    const calls = fetcher.mock.calls.length;

    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-11-10" } });
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Show records" }));

    expect(await screen.findByText("End date must be on or after start date.")).toBeInTheDocument();
    expect(fetcher.mock.calls.length).toBe(calls);
  });

  it("rejects a range of 63 days and sends no request", async () => {
    const fetcher = await renderReady();
    const calls = fetcher.mock.calls.length;

    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-01-01" } });
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-03-04" } });
    fireEvent.click(screen.getByRole("button", { name: "Show records" }));

    expect(await screen.findByText("Choose at most 62 days, including both endpoints.")).toBeInTheDocument();
    expect(fetcher.mock.calls.length).toBe(calls);
  });

  it("rejects a future date and sends no request", async () => {
    const fetcher = await renderReady();
    const calls = fetcher.mock.calls.length;

    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-11-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Show records" }));

    expect(await screen.findByText("Choose a date that isn't in the future.")).toBeInTheDocument();
    expect(fetcher.mock.calls.length).toBe(calls);
  });

  it("shows the server's own 400 under its field for a range the client itself accepted", async () => {
    const fetcher = router({ attendance: () => ({ status: 400, body: invalidRange }), audit: () => ({ status: 400, body: invalidRange }) });
    render(<AttendancePage />);
    await screen.findByLabelText("From date");

    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-10-20" } });
    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-10-25" } });
    fireEvent.click(screen.getByRole("button", { name: "Show records" }));

    expect(await screen.findByText("The range may cover at most 62 days")).toBeInTheDocument();
    expect(screen.getByLabelText("To date")).toHaveAccessibleDescription("The range may cover at most 62 days");
    expect(screen.getAllByText("Fix the date range above to see records.")).not.toHaveLength(0);
    void fetcher;
  });
});

describe("loading, empty and failure", () => {
  it("shows a loading status before the answer arrives", async () => {
    router({ attendance: () => new Promise<{ status: number; body: unknown }>(() => {}) });
    render(<AttendancePage />);

    await screen.findByLabelText("From date");
    const statuses = screen.getAllByRole("status");
    expect(statuses.some((node) => node.textContent === "Loading attendance…")).toBe(true);
  });

  it("says a valid range with nothing recorded is empty, not failed", async () => {
    router({ attendance: () => ({ status: 200, body: { from: DEFAULT_FROM, to: TODAY, page: 0, size: 50, total: 0, items: [] } }) });
    render(<AttendancePage />);

    expect(await screen.findByText(`Nothing was recorded between ${DEFAULT_FROM} and ${TODAY}.`)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("asks to wait on a 429 and offers Try again", async () => {
    router({ attendance: () => ({ status: 429, body: {} }) });
    render(<AttendancePage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests. Wait a moment, then try again.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("recovers on Try again after a generic failure", async () => {
    let fail = true;
    router({ attendance: () => (fail ? { status: 503, body: {} } : { status: 200, body: attendance }) });
    render(<AttendancePage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load attendance records. Please try again.");
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect((await screen.findAllByText("Rami Nasr")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the generic retry for a body that is not a page", async () => {
    router({ attendance: () => ({ status: 200, body: { nope: true } }) });
    render(<AttendancePage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load attendance records. Please try again.");
  });
});

describe("paging", () => {
  function bigPage(page: number, total: number) {
    return { status: 200, body: { from: DEFAULT_FROM, to: TODAY, page, size: 50, total, items: [attendance.items[0]] } };
  }

  it("pages forward and back, and disables Next on the last page", async () => {
    router({ attendance: (url) => bigPage(Number(new URL(url, "http://x").searchParams.get("page") ?? 0), 120) });
    render(<AttendancePage />);
    await screen.findByText("Showing 1–50 of 120");

    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Showing 51–100 of 120")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Showing 101–120 of 120")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("Showing 51–100 of 120")).toBeInTheDocument();
  });

  it("resets to page 0 when the route filter changes", async () => {
    const fetcher = router({ attendance: (url) => bigPage(Number(new URL(url, "http://x").searchParams.get("page") ?? 0), 120) });
    render(<AttendancePage />);
    await screen.findByText("Showing 1–50 of 120");
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await screen.findByText("Showing 51–100 of 120");

    fireEvent.change(await screen.findByLabelText("Route"), { target: { value: overview.runs[0].route.id } });

    expect(await screen.findByText("Showing 1–50 of 120")).toBeInTheDocument();
    const lastUrl = fetcher.mock.calls.at(-1)?.[0] as string;
    expect(lastUrl).not.toContain("page=1");
    expect(lastUrl).toContain("routeId=" + overview.runs[0].route.id);
  });
});

describe("tabs", () => {
  it("switches panels and moves ARIA state, keeping each tab's own content", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    const attendanceTab = screen.getByRole("tab", { name: "Attendance" });
    const auditTab = screen.getByRole("tab", { name: "Audit" });
    expect(attendanceTab).toHaveAttribute("aria-selected", "true");
    expect(auditTab).toHaveAttribute("aria-selected", "false");

    fireEvent.click(auditTab);
    expect(auditTab).toHaveAttribute("aria-selected", "true");
    expect(document.getElementById("attendance-panel")).toHaveAttribute("hidden");
    expect(document.getElementById("audit-panel")).not.toHaveAttribute("hidden");
    await screen.findByRole("table");

    fireEvent.click(attendanceTab);
    expect(await screen.findByRole("table")).toBeInTheDocument();
  });

  it("moves focus to the other tab with the arrow keys", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    const attendanceTab = screen.getByRole("tab", { name: "Attendance" });
    const auditTab = screen.getByRole("tab", { name: "Audit" });
    attendanceTab.focus();
    fireEvent.keyDown(attendanceTab, { key: "ArrowRight" });

    expect(auditTab).toHaveAttribute("aria-selected", "true");
    expect(auditTab).toHaveFocus();
  });
});

describe("stale answers", () => {
  it("ignores an answer that arrives after a newer request was made", async () => {
    let releaseFirst: (() => void) | undefined;
    let attendanceCalls = 0;
    router({
      attendance: () => {
        attendanceCalls += 1;
        if (attendanceCalls === 1) {
          // The initial, unfiltered request: deliberately never resolves until released below.
          return new Promise((resolve) => {
            releaseFirst = () =>
              resolve({ status: 200, body: { from: DEFAULT_FROM, to: TODAY, page: 0, size: 50, total: 0, items: [] } });
          });
        }
        return { status: 200, body: attendance }; // the newer, routed request
      },
    });

    render(<AttendancePage />);
    const select = await screen.findByLabelText("Route");
    // Waits for the first, now-pending attendance request to have actually been sent (not just for the
    // overview to resolve) before changing the filter, rather than racing the effect cascade that sends it.
    await waitFor(() => expect(attendanceCalls).toBeGreaterThanOrEqual(1));
    fireEvent.change(select, { target: { value: overview.runs[0].route.id } });
    await screen.findByRole("table");

    releaseFirst?.();
    await settle();
    // The stale first answer (empty) must never overwrite the later, routed answer: if it had, the
    // table would be gone, replaced by the empty-range text.
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing was recorded/)).not.toBeInTheDocument();
  });
});

describe("export", () => {
  it("downloads the file and shows its name", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));

    expect(await screen.findByText("Downloaded wassel-transport-x.csv")).toBeInTheDocument();
    expect(URL.createObjectURL).toHaveBeenCalled();
  });

  it("fails then recovers with Try again", async () => {
    let fail = true;
    router({ export: () => (fail ? new Response(JSON.stringify({ detail: "x" }), { status: 503 }) : new Response("a,b\r\n", { status: 200, headers: { "Content-Disposition": 'attachment; filename="wassel-transport-x.csv"' } })) });
    render(<AttendancePage />);
    await screen.findByRole("table");

    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't download the file. Please try again.");

    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Downloaded wassel-transport-x.csv")).toBeInTheDocument();
  });

  it("gives a refused export a generic message with no retry", async () => {
    router({ export: () => new Response(JSON.stringify({ detail: "Access denied" }), { status: 403 }) });
    render(<AttendancePage />);
    await screen.findByRole("table");

    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("You don't have access to this export.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("stays disabled while the range is invalid, and never calls the export endpoint", async () => {
    const fetcher = router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("To date"), { target: { value: "2026-11-03" } });
    fireEvent.click(screen.getByRole("button", { name: "Show records" }));
    await screen.findByText("Choose a date that isn't in the future.");

    const downloadButton = screen.getByRole("button", { name: "Download CSV" });
    expect(downloadButton).toBeDisabled();
    expect(screen.getByText("Fix the date range above before downloading.")).toBeInTheDocument();
    expect(fetcher.mock.calls.some((call) => String(call[0]).includes("/export"))).toBe(false);
  });

  it("always mentions the whole-school scope next to the button", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    expect(screen.getByText(/always covers the whole school/)).toBeInTheDocument();
  });

  it("keeps the applied range in the label and the export URL when From is edited without Apply", async () => {
    const fetcher = router();
    render(<AttendancePage />);
    await screen.findByRole("table");
    expect(screen.getByText(`Downloads ${DEFAULT_FROM} to ${TODAY}`)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("From date"), { target: { value: "2026-01-01" } });
    // Apply (Show records) was never pressed.
    expect(screen.getByText(`Downloads ${DEFAULT_FROM} to ${TODAY}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Download CSV" }));
    await screen.findByText("Downloaded wassel-transport-x.csv");

    const exportUrl = fetcher.mock.calls.map((call) => String(call[0])).find((url) => url.includes("/export"));
    expect(exportUrl).toContain(`from=${DEFAULT_FROM}`);
    expect(exportUrl).toContain(`to=${TODAY}`);
  });
});

describe("mobile and table accessibility", () => {
  it("keeps every control at tap size", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    const controls = document.querySelectorAll("button, input, select");
    expect(controls.length).toBeGreaterThan(0);
    for (const control of Array.from(controls)) {
      expect(control).toHaveStyle({ minHeight: "44px" });
    }
  });

  it("gives every attendance row a card for a screen too narrow for the table", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    const list = screen.getByRole("list", { name: /Attendance,/ });
    const cards = within(list).getAllByRole("listitem");
    expect(cards.length).toBe(attendance.items.length);
    expect(cards[0]).toHaveTextContent("Picked up");
  });

  it("makes the table's scroll box reachable by keyboard and named, for both tabs", async () => {
    router();
    render(<AttendancePage />);
    await screen.findByRole("table");

    const box = screen.getByRole("region", { name: /Attendance,.*table/ });
    expect(box).toHaveAttribute("tabindex", "0");
    expect(within(box).getByRole("table")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Audit" }));
    await screen.findByRole("table");
    const auditBox = screen.getByRole("region", { name: /Audit,.*table/ });
    expect(auditBox).toHaveAttribute("tabindex", "0");
  });
});

describe("negative control", () => {
  it("shows no rows for a 403, even though the stubbed body is a valid attendance page", async () => {
    router({ attendance: () => ({ status: 403, body: attendance }) });
    render(<AttendancePage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("You don't have access to attendance records.");
    expect(screen.queryByText("Rami Nasr")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
