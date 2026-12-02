// The live control screen (SCRUM-274), end to end against a stubbed fetch — the real request() runs, like
// runs.test.ts, rather than mocking the API modules — so these exercise useLivePolling, liveRunViews,
// RunControlRow, FreshnessStatus and ReassignDriverPanel together the way the browser would.

import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Driver } from "@/lib/api/drivers";
import type { RouteSummary } from "@/lib/api/routes";
import type { RunLocation, RunsDay, RunSummary } from "@/lib/api/runs";
import { LOCATIONS_POLL_MS, RUNS_POLL_MS } from "./useLivePolling";
import LiveRunsPage from "./page";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

const BASE = "http://localhost:8080/api/head-of-transport";

function jsonResponse(status: number, body: unknown) {
  return Promise.resolve({ ok: status < 300, status, json: () => Promise.resolve(body) });
}

interface Backend {
  runsDay: { status: number; body: unknown };
  locations: { status: number; body: unknown };
  drivers: { status: number; body: unknown };
  routes: { status: number; body: unknown };
  reassign: { status: number; body: unknown };
  reassignments: { status: number; body: unknown };
}

function defaultBackend(): Backend {
  return {
    runsDay: { status: 200, body: { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [] } satisfies RunsDay },
    locations: { status: 200, body: [] },
    drivers: { status: 200, body: [] },
    routes: { status: 200, body: [] },
    reassign: { status: 500, body: {} },
    reassignments: { status: 200, body: [] },
  };
}

function stubBackend(backend: Backend) {
  const fetchMock = vi.fn((url: string, init?: { method?: string }) => {
    const path = url.replace(BASE, "");
    if (path === "/runs") return jsonResponse(backend.runsDay.status, backend.runsDay.body);
    if (path === "/runs/locations") return jsonResponse(backend.locations.status, backend.locations.body);
    if (path === "/drivers") return jsonResponse(backend.drivers.status, backend.drivers.body);
    if (path === "/routes") return jsonResponse(backend.routes.status, backend.routes.body);
    if (/^\/runs\/[^/]+\/reassignments$/.test(path)) {
      return (init?.method ?? "GET") === "POST"
        ? jsonResponse(backend.reassign.status, backend.reassign.body)
        : jsonResponse(backend.reassignments.status, backend.reassignments.body);
    }
    throw new Error(`Unhandled fetch in test: ${path}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function run(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    id: "run-1",
    date: "2026-11-16",
    direction: "MORNING",
    state: "IN_PROGRESS",
    schoolTime: "07:30",
    startedAt: "2026-11-16T05:00:00Z",
    endedAt: null,
    route: { id: "route-1", name: "Hamra" },
    vehicle: { id: "v-1", plateNumber: "A 123456", capacity: 14 },
    driver: { id: "d-1", firstName: "Karim", lastName: "Haddad" },
    counts: { students: 5, absent: 0, pickedUp: 2, droppedOff: 0, notPresent: 0 },
    locationSharing: true,
    ...overrides,
  };
}

function location(overrides: Partial<RunLocation> = {}): RunLocation {
  return {
    runId: "run-1",
    status: "LIVE",
    position: { latitude: 33.89, longitude: 35.5, accuracyMeters: 10, receivedAt: "2026-11-16T05:20:00Z", ageSeconds: 8 },
    remainingStops: 2,
    nextStop: {
      studentId: "s-1",
      firstName: "Hadi",
      lastName: "Rizk",
      plannedTime: "07:18",
      estimate: { arrivesAt: "2026-11-16T05:22:00Z", secondsAway: 120 },
    },
    ...overrides,
  };
}

function driver(id: string, status: Driver["status"] = "active"): Driver {
  return {
    id,
    firstName: id,
    lastName: "x",
    phone: "+961 3 000 000",
    email: `${id}@example.com`,
    status,
    invitedAt: "2026-09-01T08:00:00Z",
    assignedVehicleId: null,
  };
}

function route(id: string, driverId: string): RouteSummary {
  return {
    id,
    name: id,
    vehicle: { id: `v-${id}`, plateNumber: "A 1", capacity: 14 },
    driver: { id: driverId, firstName: "x", lastName: "y" },
    studentCount: 3,
    seatsLeft: 11,
  };
}

// Matches liveRuns.ts's formatClockTime: HH:mm:ss in the school's zone, not the test machine's local zone.
function clock(ms: number): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Beirut",
  }).format(new Date(ms));
}

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Live runs page: loading and date", () => {
  it("shows a loading status before the first answer, then the date", async () => {
    const backend = defaultBackend();
    stubBackend(backend);
    render(<LiveRunsPage />);
    expect(screen.getByText("Loading live runs…")).toBeInTheDocument();
    await flush();
    expect(screen.getByText(/Monday 16 November 2026/)).toBeInTheDocument();
    expect(screen.queryByText("Loading live runs…")).not.toBeInTheDocument();
  });

  it("has a visually hidden heading for the run list, under the page's own h1", async () => {
    stubBackend(defaultBackend());
    render(<LiveRunsPage />);
    await flush();
    expect(screen.getByRole("heading", { level: 1, name: "Live runs" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Today's runs" })).toBeInTheDocument();
  });
});

describe("Live runs page: empty states", () => {
  it("says no runs are waiting to start or in progress on an ordinary school day with none", async () => {
    stubBackend(defaultBackend());
    render(<LiveRunsPage />);
    await flush();
    expect(screen.getByText("No runs are waiting to start or in progress.")).toBeInTheDocument();
  });

  it("says the school is closed on a holiday", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "HOLIDAY", runs: [] };
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();
    expect(screen.getByText("School is closed today, so no runs are scheduled.")).toBeInTheDocument();
    expect(screen.queryByText("No runs are waiting to start or in progress.")).not.toBeInTheDocument();
  });

  it("says all of today's runs have finished when every run is FINISHED (S301)", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [run({ id: "a", state: "FINISHED" }), run({ id: "b", state: "FINISHED", direction: "AFTERNOON" })],
    };
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();
    expect(screen.getByText("All of today's runs have finished.")).toBeInTheDocument();
    expect(screen.queryByText("No runs are waiting to start or in progress.")).not.toBeInTheDocument();
  });
});

describe("Live runs page: rows", () => {
  it("renders LIVE, STALE and both UNAVAILABLE reasons, with planned and live-estimate as separate items, and never the word late", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [
        run({ id: "live-run", route: { id: "r1", name: "Hamra" } }),
        run({ id: "stale-run", route: { id: "r2", name: "Verdun" }, direction: "AFTERNOON" }),
        run({ id: "not-sharing-run", route: { id: "r3", name: "Achrafieh" }, locationSharing: false }),
        run({ id: "no-fix-run", route: { id: "r4", name: "Gemmayze" } }),
      ],
    };
    backend.locations.body = [
      location({ runId: "live-run" }),
      location({
        runId: "stale-run",
        status: "STALE",
        position: { latitude: 33.89, longitude: 35.5, accuracyMeters: 10, receivedAt: "2026-11-16T05:18:00Z", ageSeconds: 140 },
        nextStop: { studentId: "s-2", firstName: "Sara", lastName: "Khoury", plannedTime: null, estimate: null },
      }),
      location({ runId: "not-sharing-run", status: "UNAVAILABLE", position: null, nextStop: null }),
      location({ runId: "no-fix-run", status: "UNAVAILABLE", position: null, nextStop: null }),
    ];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByText("Last seen 2 min ago")).toBeInTheDocument();
    expect(screen.getByText("Driver is not sharing location")).toBeInTheDocument();
    expect(screen.getByText("No recent position")).toBeInTheDocument();

    expect(screen.queryByText(/late/i)).not.toBeInTheDocument();
  });

  it("the same route's morning and afternoon runs, both in progress, get distinct headings and reassign buttons (S3)", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [
        run({ id: "morning-run", direction: "MORNING" }),
        run({ id: "afternoon-run", direction: "AFTERNOON" }),
      ],
    };
    backend.locations.body = [
      location({ runId: "morning-run" }),
      location({ runId: "afternoon-run", nextStop: null }),
    ];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    expect(screen.getByRole("heading", { name: "Hamra (morning)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hamra (afternoon)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reassign driver for Hamra (afternoon)" })).toBeInTheDocument();
  });

  it("shows a NOT_STARTED run as 'Not started', alongside an IN_PROGRESS one, both with a Reassign driver button (S301)", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [
        run({ id: "not-started-run", route: { id: "r1", name: "Hamra" }, state: "NOT_STARTED", startedAt: null }),
        run({ id: "in-progress-run", route: { id: "r2", name: "Verdun" }, direction: "AFTERNOON" }),
      ],
    };
    backend.locations.body = [location({ runId: "in-progress-run" })];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reassign driver for Verdun (afternoon)" })).toBeInTheDocument();
  });

  it("a FINISHED run never gets a row or a Reassign button, even with a stray location row for it (S301)", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [run({ id: "finished-run", state: "FINISHED" })],
    };
    backend.locations.body = [location({ runId: "finished-run" })];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    expect(screen.queryByRole("heading", { name: "Hamra (morning)" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reassign driver/ })).not.toBeInTheDocument();
    expect(screen.getByText("All of today's runs have finished.")).toBeInTheDocument();
  });
});

describe("Live runs page: errors", () => {
  it("first-load failure shows an alert with Retry and no data", async () => {
    const backend = defaultBackend();
    backend.runsDay.status = 500;
    backend.runsDay.body = {};
    backend.locations.status = 500;
    backend.locations.body = {};
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load live runs.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("a later poll failure keeps the last good data and offers Retry; Retry recovers it", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [run()],
    };
    backend.locations.body = [location()];
    const fetchMock = stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();
    expect(screen.getByText("Hamra (morning)")).toBeInTheDocument();

    backend.locations.status = 503;
    backend.locations.body = {};
    await advance(LOCATIONS_POLL_MS);
    // Data is already on screen, so this is informational (role="status"), not role="alert" (S2): it
    // mustn't interrupt the way a first-load failure or a wrong-role message does.
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't refresh bus positions.");
    expect(screen.getByText(/Showing positions from/)).toBeInTheDocument();
    expect(screen.getByText("Hamra (morning)")).toBeInTheDocument();

    backend.locations.status = 200;
    backend.locations.body = [location()];
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await flush();
    expect(screen.queryByText(/Couldn't refresh/)).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalled();
  });

  it("only /runs/locations failing: names the positions and their time, and nothing reads as live", async () => {
    const t0 = Date.UTC(2026, 10, 16, 5, 20, 0);
    vi.setSystemTime(t0);
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    stubBackend(backend);
    const { container } = render(<LiveRunsPage />);
    await flush();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByText(/Live estimate/)).toBeInTheDocument();

    backend.locations.status = 503;
    backend.locations.body = {};
    // Two locations polls fail; /runs answers at 30 s, so the latest read overall is newer than the positions.
    await advance(RUNS_POLL_MS);
    // S2: role="status" (data is showing), and the headline text alone never embeds the timestamp — the
    // timestamp is a separate, non-live sibling, so it can't cause the status region to re-announce.
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't refresh bus positions.");
    expect(screen.getByText(`Showing positions from ${clock(t0)}.`)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`Last updated ${clock(t0 + RUNS_POLL_MS)}`))).toBeInTheDocument();

    const row = screen.getByRole("listitem");
    expect(within(row).getByText(`Position as of ${clock(t0)} (not refreshing)`)).toBeInTheDocument();
    expect(within(row).queryByText("Live")).not.toBeInTheDocument();
    expect(container.querySelector(".animate-ping")).toBeNull();
    expect(within(row).queryByText(/Live estimate/)).not.toBeInTheDocument();
    expect(within(row).getByText("No live estimate: positions not refreshing.")).toBeInTheDocument();
    // The schedule doesn't depend on GPS, so the planned time stays.
    expect(within(row).getByText("07:18")).toBeInTheDocument();

    backend.locations.status = 200;
    backend.locations.body = [location()];
    await advance(LOCATIONS_POLL_MS);
    expect(screen.queryByText(/Couldn't refresh/)).not.toBeInTheDocument();
    expect(within(row).getByText("Live")).toBeInTheDocument();
    expect(within(row).getByText(/Live estimate/)).toBeInTheDocument();
  });

  it("only /runs failing: names the runs and their time; positions still read as live", async () => {
    const t0 = Date.UTC(2026, 10, 16, 5, 20, 0);
    vi.setSystemTime(t0);
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    backend.runsDay.status = 503;
    backend.runsDay.body = {};
    await advance(RUNS_POLL_MS);
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't refresh the runs.");
    expect(screen.getByText(`Showing runs from ${clock(t0)}.`)).toBeInTheDocument();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByText(/Live estimate/)).toBeInTheDocument();
  });

  it("both failing: names both times", async () => {
    const t0 = Date.UTC(2026, 10, 16, 5, 20, 0);
    vi.setSystemTime(t0);
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    backend.runsDay.status = 503;
    backend.locations.status = 503;
    await advance(RUNS_POLL_MS);
    expect(screen.getByRole("status")).toHaveTextContent("Couldn't refresh.");
    expect(
      screen.getByText(`Showing runs from ${clock(t0)} and bus positions from ${clock(t0)}.`),
    ).toBeInTheDocument();
    expect(screen.queryByText("Live")).not.toBeInTheDocument();
  });

  it("a 403 mid-session shows the wrong-role message", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    backend.locations.status = 403;
    backend.locations.body = { detail: "Access denied" };
    await advance(LOCATIONS_POLL_MS);
    expect(screen.getByRole("alert")).toHaveTextContent("You don't have permission to view live runs.");
  });

  it("once polling has stopped (403), rows stop reading as live and say when the positions are from", async () => {
    const t0 = Date.UTC(2026, 10, 16, 5, 20, 0);
    vi.setSystemTime(t0);
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    stubBackend(backend);
    const { container } = render(<LiveRunsPage />);
    await flush();
    expect(screen.getByText("Live")).toBeInTheDocument();

    backend.locations.status = 403;
    backend.locations.body = { detail: "Access denied" };
    await advance(LOCATIONS_POLL_MS);

    const row = screen.getByRole("listitem");
    expect(within(row).getByText(`Position as of ${clock(t0)} (not refreshing)`)).toBeInTheDocument();
    expect(within(row).queryByText("Live")).not.toBeInTheDocument();
    expect(container.querySelector(".animate-ping")).toBeNull();
    expect(within(row).queryByText(/Live estimate/)).not.toBeInTheDocument();
  });

  it("keeps both live regions mounted from the start, so a later failure is announced", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();
    const status = screen.getAllByRole("status").find((el) => el.textContent === "");
    expect(status).toBeDefined();
    expect(screen.getAllByRole("alert").some((el) => el.textContent === "")).toBe(true);

    backend.locations.status = 503;
    backend.locations.body = {};
    await advance(LOCATIONS_POLL_MS * 2);
    // The same element that was already in the page now holds the text.
    expect(status).toHaveTextContent("Couldn't refresh bus positions.");
  });
});

describe("Live runs page: opening the reassign panel", () => {
  it("opens the dialog from a row's Reassign driver button, with the eligible drivers and history loaded", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    backend.drivers.body = [driver("d-1"), driver("d-2")];
    backend.routes.body = [route("route-1", "d-1")];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    const reassignButton = screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" });
    // A real click focuses the button before the click handler runs (so openReassign's
    // document.activeElement capture is the button); fireEvent.click alone doesn't move focus in jsdom.
    reassignButton.focus();
    fireEvent.click(reassignButton);
    await flush();

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(/Reassign driver — Hamra/)).toBeInTheDocument();
    expect(within(dialog).getByRole("combobox", { name: "New driver" })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: "d-2 x" })).toBeInTheDocument();

    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(reassignButton).toHaveFocus();
    await advance(500); // lets the exit animation finish unmounting the dialog
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("if the run finishes while the panel is open, closing it restores focus to the page, not a removed button", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run()] };
    backend.locations.body = [location()];
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    const reassignButton = screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" });
    reassignButton.focus();
    fireEvent.click(reassignButton);
    await flush();
    const dialog = screen.getByRole("dialog");

    // The run ends and drops out of /runs' IN_PROGRESS list while the dialog is still open: its row, and
    // the button that opened the dialog, unmount underneath it.
    backend.runsDay.body = { date: "2026-11-16", dayType: "SCHOOL_DAY", runs: [run({ state: "FINISHED" })] };
    await advance(RUNS_POLL_MS);
    expect(screen.queryByRole("button", { name: /Reassign driver/ })).not.toBeInTheDocument();

    // Focus moves synchronously inside onClose, before the exit animation even starts, so this doesn't
    // need to wait one out.
    fireEvent.keyDown(dialog, { key: "Escape" });
    await flush();
    expect(document.activeElement).toBe(screen.getByRole("main"));
  });

  it("reassigning a NOT_STARTED run sends driverId/fromDriverId, shows success, and reloads /runs (SCRUM-301)", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [
        run({ id: "not-started-run", state: "NOT_STARTED", startedAt: null }),
        run({ id: "in-progress-run", route: { id: "route-2", name: "Verdun" }, direction: "AFTERNOON" }),
      ],
    };
    backend.locations.body = [location({ runId: "in-progress-run" })];
    backend.drivers.body = [driver("d-1"), driver("d-2")];
    backend.routes.body = [route("route-1", "d-1")];
    backend.reassign = {
      status: 201,
      body: run({
        id: "not-started-run",
        state: "NOT_STARTED",
        startedAt: null,
        driver: { id: "d-2", firstName: "d-2", lastName: "x" },
      }),
    };
    const fetchMock = stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    const reassignButton = screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" });
    reassignButton.focus();
    fireEvent.click(reassignButton);
    await flush();
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByRole("combobox", { name: "New driver" }), { target: { value: "d-2" } });
    // Reflects the backend's post-change world before the panel reloads candidates on success (as
    // ReassignDriverPanel.test.tsx's own success test does), so d-1 reads as spare, not still "on a route".
    backend.routes.body = [route("route-1", "d-2")];
    fireEvent.click(within(dialog).getByRole("button", { name: "Submit" }));
    await flush();

    // The real request(), behind the stubbed fetch: only the fields useReassign.submit actually sends —
    // no `reason` key at all when none was typed (useReassign.ts: "A blank reason is left out, not sent
    // as \"\"").
    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        url === `${BASE}/runs/not-started-run/reassignments` && (init as { method?: string } | undefined)?.method === "POST",
    );
    expect(postCall).toBeDefined();
    const [, postInit] = postCall as [string, { body: string }];
    expect(JSON.parse(postInit.body)).toEqual({ driverId: "d-2", fromDriverId: "d-1" });

    expect(within(dialog).getByRole("status")).toHaveTextContent(
      "d-2 x now drives Hamra, from now on, for both of today's runs.",
    );

    // /runs was loaded again (the initial load, plus the post-success refreshRuns()).
    const runsCalls = fetchMock.mock.calls.filter(([url]) => url === `${BASE}/runs`);
    expect(runsCalls.length).toBeGreaterThanOrEqual(2);

    // Closes it: Escape moves focus back to the button synchronously, inside onClose, before the exit
    // animation even starts (same proof the "if the run finishes while the panel is open" test above uses,
    // rather than timing out the exit animation with advance(500) — a second such wait in one file is what
    // made the dialog's own entry animation flake in CI; see the note in step 3 of this ticket's follow-up).
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(reassignButton).toHaveFocus();
    await flush();
  });

  it("a 409 'Run is FINISHED' answer on a NOT_STARTED run's reassignment shows the finished message (SCRUM-301)", async () => {
    const backend = defaultBackend();
    backend.runsDay.body = {
      date: "2026-11-16",
      dayType: "SCHOOL_DAY",
      runs: [run({ id: "not-started-run", state: "NOT_STARTED", startedAt: null })],
    };
    backend.drivers.body = [driver("d-1"), driver("d-2")];
    backend.routes.body = [route("route-1", "d-1")];
    backend.reassign = { status: 409, body: { detail: "Run is FINISHED, so it cannot be reassigned" } };
    stubBackend(backend);
    render(<LiveRunsPage />);
    await flush();

    const reassignButton = screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" });
    reassignButton.focus();
    fireEvent.click(reassignButton);
    await flush();
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByRole("combobox", { name: "New driver" }), { target: { value: "d-2" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Submit" }));
    await flush();

    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "This run has already finished, so its driver can't be changed.",
    );

    // Closes it the same lightweight way as above: the synchronous focus-return proves Escape closed it,
    // without timing out the exit animation.
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(reassignButton).toHaveFocus();
    await flush();
  });
});
