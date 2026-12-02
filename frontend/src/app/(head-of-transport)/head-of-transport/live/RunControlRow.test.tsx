// RunControlRow (SCRUM-274): a pure presentational component driven by an ActiveRunView, so these render it
// directly with hand-built views instead of going through the API.

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RunSummary } from "@/lib/api/runs";
import { sizing } from "@/styles/tokens";
import type { ActiveRunView } from "./liveRuns";
import { RunControlRow } from "./RunControlRow";

// LabelledItem bolds the label in its own <span>, so the label+value text is split across elements; the
// default getByText(string) only looks at an element's direct text-node children (not nested elements), so
// it never finds the combined "Planned 07:18" wording. This checks the element's full textContent instead.
function fullText(expected: string) {
  return (_: string, element: Element | null) =>
    element?.tagName.toLowerCase() === "p" && element.textContent === expected;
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

function view(overrides: Partial<ActiveRunView> = {}): ActiveRunView {
  return {
    run: run(),
    freshness: "LIVE",
    unavailableReason: null,
    position: { latitude: 33.89, longitude: 35.5, accuracyMeters: 10, receivedAt: "2026-11-16T05:20:00Z", ageSeconds: 8 },
    remainingStops: 3,
    nextStop: {
      studentId: "s-1",
      firstName: "Hadi",
      lastName: "Rizk",
      plannedTime: "07:18",
      liveEstimate: { arrivesAt: "2026-11-16T04:22:00Z", secondsAway: 240 },
    },
    serverLateFlag: null,
    ...overrides,
  };
}

describe("RunControlRow", () => {
  it("shows the route with its direction, the driver, remaining stops and next stop's student", () => {
    render(<RunControlRow view={view()} onReassign={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Hamra (morning)" })).toBeInTheDocument();
    expect(screen.getByText(/Karim Haddad/)).toBeInTheDocument();
    expect(screen.getByText("3 stops left")).toBeInTheDocument();
    expect(screen.getByText(/Hadi Rizk/)).toBeInTheDocument();
  });

  it("while positions aren't refreshing, the remaining stops and next stop say when they are from", () => {
    const since = new Date("2026-11-16T05:20:00Z");
    render(<RunControlRow view={view()} onReassign={vi.fn()} positionsNotRefreshingSince={since} />);
    // 05:20:00Z is 07:20:00 in Beirut (UTC+2 in November).
    expect(screen.getByText(/3 stops left \(as of 07:20:00\)/)).toBeInTheDocument();
    expect(screen.getByText(/Next stop: Hadi Rizk \(as of 07:20:00\)/)).toBeInTheDocument();
  });

  it("when positions are refreshing, the remaining stops and next stop carry no 'as of'", () => {
    render(<RunControlRow view={view()} onReassign={vi.fn()} />);
    expect(screen.queryByText(/as of/)).not.toBeInTheDocument();
  });

  it("the direction is part of the heading, not only readable elsewhere, so two runs of one route differ", () => {
    render(<RunControlRow view={view({ run: run({ direction: "AFTERNOON" }) })} onReassign={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "Hamra (afternoon)" })).toBeInTheDocument();
  });

  it("shows the run's progress: morning counts pickedUp of students (absent included)", () => {
    render(
      <RunControlRow
        view={view({ run: run({ counts: { students: 5, absent: 1, pickedUp: 3, droppedOff: 0, notPresent: 0 } }) })}
        onReassign={vi.fn()}
      />,
    );
    expect(screen.getByText(/Picked up 3 of 5/)).toBeInTheDocument();
  });

  it("shows the run's progress: afternoon counts droppedOff of students minus absent", () => {
    render(
      <RunControlRow
        view={view({
          run: run({
            direction: "AFTERNOON",
            counts: { students: 5, absent: 1, pickedUp: 4, droppedOff: 2, notPresent: 0 },
          }),
        })}
        onReassign={vi.fn()}
      />,
    );
    expect(screen.getByText(/Dropped off 2 of 4/)).toBeInTheDocument();
  });

  it("the Reassign button's accessible name includes the direction", () => {
    render(<RunControlRow view={view()} onReassign={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" })).toBeInTheDocument();
  });

  it("shows planned and the live estimate as two separate labelled items (06:22 Beirut time)", () => {
    render(<RunControlRow view={view()} onReassign={vi.fn()} />);
    expect(screen.getByText(fullText("Planned 07:18"))).toBeInTheDocument();
    expect(screen.getByText(fullText("Live estimate about 06:22"))).toBeInTheDocument();
  });

  it("an afternoon run with no planned time shows only the estimate", () => {
    render(
      <RunControlRow
        view={view({
          run: run({ direction: "AFTERNOON" }),
          nextStop: {
            studentId: "s-1",
            firstName: "Sara",
            lastName: "Khoury",
            plannedTime: null,
            liveEstimate: { arrivesAt: "2026-11-16T04:22:00Z", secondsAway: 240 },
          },
        })}
        onReassign={vi.fn()}
      />,
    );
    expect(screen.queryByText(/Planned/)).not.toBeInTheDocument();
    expect(screen.getByText(fullText("Live estimate about 06:22"))).toBeInTheDocument();
  });

  it.each([
    ["STALE", null, "position too old"],
    ["UNAVAILABLE", "NOT_SHARING", "driver not sharing"],
    ["UNAVAILABLE", "NO_RECENT_POSITION", "no recent position"],
  ] as const)("a null estimate under %s/%s says why in plain words: %s", (freshness, reason, expected) => {
    render(
      <RunControlRow
        view={view({
          freshness,
          unavailableReason: reason,
          position: null,
          nextStop: { studentId: "s-1", firstName: "Hadi", lastName: "Rizk", plannedTime: "07:18", liveEstimate: null },
        })}
        onReassign={vi.fn()}
      />,
    );
    expect(screen.getByText(`No live estimate: ${expected}.`)).toBeInTheDocument();
  });

  it("LIVE with no estimate means the next stop has no map pin, not \"no position yet\" (S1)", () => {
    render(
      <RunControlRow
        view={view({
          freshness: "LIVE",
          nextStop: { studentId: "s-1", firstName: "Hadi", lastName: "Rizk", plannedTime: "07:18", liveEstimate: null },
        })}
        onReassign={vi.fn()}
      />,
    );
    expect(screen.getByText("No live estimate: next stop has no map pin.")).toBeInTheDocument();
    // Still genuinely live: the badge and the missing-estimate reason must never contradict each other.
    expect(screen.getByText("Live")).toBeInTheDocument();
  });

  it("a Live badge next to \"no position yet\" is impossible: that reason only occurs with no location row, which FreshnessStatus reads as unknown, not live", () => {
    render(
      <RunControlRow
        view={view({
          freshness: null,
          unavailableReason: null,
          position: null,
          nextStop: { studentId: "s-1", firstName: "Hadi", lastName: "Rizk", plannedTime: "07:18", liveEstimate: null },
        })}
        onReassign={vi.fn()}
      />,
    );
    expect(screen.getByText("No live estimate: no position yet.")).toBeInTheDocument();
    expect(screen.queryByText("Live")).not.toBeInTheDocument();
    expect(screen.getByText("Position unknown")).toBeInTheDocument();
  });

  it("all stops done: no next-stop block", () => {
    render(<RunControlRow view={view({ remainingStops: 0, nextStop: null })} onReassign={vi.fn()} />);
    expect(screen.getByText("All stops done")).toBeInTheDocument();
    expect(screen.queryByText(/Next stop/)).not.toBeInTheDocument();
  });

  it("never prints the word late anywhere", () => {
    render(<RunControlRow view={view()} onReassign={vi.fn()} />);
    expect(screen.queryByText(/late/i)).not.toBeInTheDocument();
  });

  it("calls onReassign from the row's button", async () => {
    const onReassign = vi.fn();
    render(<RunControlRow view={view()} onReassign={onReassign} />);
    const { default: userEvent } = await import("@testing-library/user-event");
    await userEvent.click(screen.getByRole("button", { name: /Reassign driver/i }));
    expect(onReassign).toHaveBeenCalledTimes(1);
  });
});

describe("RunControlRow: NOT_STARTED run (SCRUM-301)", () => {
  function notStartedView(overrides: Partial<ActiveRunView> = {}): ActiveRunView {
    return view({
      run: run({ state: "NOT_STARTED", startedAt: null }),
      freshness: null,
      unavailableReason: null,
      position: null,
      remainingStops: null,
      nextStop: null,
      ...overrides,
    });
  }

  it("shows 'Not started' instead of any freshness status", () => {
    render(<RunControlRow view={notStartedView()} onReassign={vi.fn()} />);
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(screen.queryByText("Live")).not.toBeInTheDocument();
    expect(screen.queryByText("Position unknown")).not.toBeInTheDocument();
  });

  it("shows the roster count (5 students) instead of a progress count, no 'Picked up'/'Dropped off'", () => {
    render(<RunControlRow view={notStartedView()} onReassign={vi.fn()} />);
    expect(screen.getByText(/5 students/)).toBeInTheDocument();
    expect(screen.queryByText(/Picked up/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Dropped off/)).not.toBeInTheDocument();
  });

  it("shows no stops, next-stop or GPS-estimate wording at all", () => {
    render(<RunControlRow view={notStartedView()} onReassign={vi.fn()} />);
    expect(screen.queryByText(/stops left/)).not.toBeInTheDocument();
    expect(screen.queryByText("Stops unknown")).not.toBeInTheDocument();
    expect(screen.queryByText("All stops done")).not.toBeInTheDocument();
    expect(screen.queryByText(/Next stop/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Live estimate/)).not.toBeInTheDocument();
    expect(screen.queryByText(/No live estimate/)).not.toBeInTheDocument();
  });

  it("shows no 'as of' wording even while positions aren't refreshing", () => {
    render(
      <RunControlRow
        view={notStartedView()}
        onReassign={vi.fn()}
        positionsNotRefreshingSince={new Date("2026-11-16T05:20:00Z")}
      />,
    );
    expect(screen.queryByText(/as of/)).not.toBeInTheDocument();
    expect(screen.queryByText(/not refreshing/)).not.toBeInTheDocument();
  });

  it("keeps the Reassign driver button, with its tap-target height", () => {
    render(<RunControlRow view={notStartedView()} onReassign={vi.fn()} />);
    const button = screen.getByRole("button", { name: "Reassign driver for Hamra (morning)" });
    expect(button).toHaveStyle({ minHeight: sizing.tapTarget });
  });

  it("calls onReassign from the row's button", async () => {
    const onReassign = vi.fn();
    render(<RunControlRow view={notStartedView()} onReassign={onReassign} />);
    const { default: userEvent } = await import("@testing-library/user-event");
    await userEvent.click(screen.getByRole("button", { name: /Reassign driver/i }));
    expect(onReassign).toHaveBeenCalledTimes(1);
  });

  it("never prints the word late", () => {
    render(<RunControlRow view={notStartedView()} onReassign={vi.fn()} />);
    expect(screen.queryByText(/late/i)).not.toBeInTheDocument();
  });

  it("the 'Not started' mark has its own shape, not color alone (an svg icon next to the label)", () => {
    const { container } = render(<RunControlRow view={notStartedView()} onReassign={vi.fn()} />);
    expect(screen.getByText("Not started").closest("span")?.querySelector("svg")).not.toBeNull();
    expect(container).toBeTruthy();
  });
});
