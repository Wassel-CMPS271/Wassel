// The live control screen's view of today's runs (SCRUM-274/SCRUM-301): GET /runs joined with
// GET /runs/locations on run.id === location.runId. Pure, so the screen and its tests share it.
//
// Every field is the server's, as it came. The client never re-classifies freshness (status is the
// server's LIVE / STALE / UNAVAILABLE until the next poll) and never decides lateness: the contract
// forbids comparing plannedTime with the live estimate (docs/contracts/runs.md, "Planned and live are
// different things"), so the two stay in separate fields. A NOT_STARTED run has no freshness, position,
// stops or next stop at all (there is nothing to poll yet), so it always gets the same null-location shape
// as an IN_PROGRESS run that /locations hasn't answered for yet; RunControlRow tells the two apart by
// `run.state`, not by freshness.

import type {
  BusPosition,
  Estimate,
  LocationStatus,
  RunLocation,
  RunSummary,
} from "@/lib/api/runs";

// "HH:mm:ss" in the school's zone (Asia/Beirut), for when this screen last read something ("Last updated",
// "Position as of"). These moments are the browser's own clock, not the server's, but they're shown in the
// school's zone like every other time on this screen (formatArrival, formatWhen), so a head never has to
// convert between two clocks on one page.
export function formatClockTime(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "Asia/Beirut",
  }).format(date);
}

// "Hamra (morning)" / "Hamra (afternoon)": a route's two runs share its name (docs/contracts/runs.md,
// Run.route), and either can be IN_PROGRESS first, so both can be active together. Used wherever a run is
// named on screen or to a screen reader (the row heading, the Reassign button, the dialog title) so two
// rows for one route are never announced as the same thing.
export function runLabel(run: RunSummary): string {
  return `${run.route.name} (${run.direction === "MORNING" ? "morning" : "afternoon"})`;
}

// Why an UNAVAILABLE run has no position, from RunSummary.locationSharing (head-only nuance in the
// contract): false is "driver not sharing", true is "no recent position" (no fix yet, or older than 5 min).
export type UnavailableReason = "NOT_SHARING" | "NO_RECENT_POSITION";

export interface NextStopView {
  studentId: string;
  firstName: string;
  lastName: string;
  // The schedule, "HH:mm" school-local. Null on an afternoon run or when the stop has no planned time.
  plannedTime: string | null;
  // The server's live estimate (arrivesAt moment + secondsAway). Null unless freshness is LIVE, and null
  // when the stop has no pin. Never combined with plannedTime: `secondsAway: 0` is not "arrived" either.
  liveEstimate: Estimate | null;
}

export interface ActiveRunView {
  run: RunSummary;
  // Null when the run is NOT_STARTED (nothing to poll yet: the screen says "Not started", never "position
  // unknown"), or when it's IN_PROGRESS but has no row in /locations yet (the two reads race, or
  // /locations hasn't answered: the screen says "position unknown"). Neither is UNAVAILABLE.
  freshness: LocationStatus | null;
  // Set only when freshness is UNAVAILABLE.
  unavailableReason: UnavailableReason | null;
  // Present exactly when freshness is LIVE or STALE (the server's rule). ageSeconds is the server's.
  position: BusPosition | null;
  // Stops still to do; null without a location row.
  remainingStops: number | null;
  // Null when remainingStops is 0 or there is no location row.
  nextStop: NextStopView | null;
  // Reserved for a lateness flag. The backend has no such flag for the head of transportation yet (only a
  // parent's LATE inbox entry exists, docs/contracts/runs.md "Live ETA and stop progress"), and the
  // contract forbids working one out here from plannedTime and the live estimate. Always null until a
  // head-of-transport endpoint sends one; map that field here then.
  serverLateFlag: null;
}

// Today's runs that are NOT_STARTED or IN_PROGRESS (SCRUM-301), in /runs order (GET /routes order, each
// route's morning run before its afternoon run). FINISHED runs are dropped: the live screen has nothing to
// control on them. Only an IN_PROGRESS run is matched to a location row; a NOT_STARTED run never has one
// to poll, so a stray row for it (the two reads raced, e.g. it started between them) is ignored the same
// way a location for a FINISHED run is, until the next poll brings both in line. `locations` is null
// before /locations first answers.
export function liveRunViews(
  runs: readonly RunSummary[],
  locations: readonly RunLocation[] | null,
): ActiveRunView[] {
  const byRunId = new Map((locations ?? []).map((location) => [location.runId, location]));
  return runs
    .filter((run) => run.state === "NOT_STARTED" || run.state === "IN_PROGRESS")
    .map((run) => toView(run, run.state === "IN_PROGRESS" ? byRunId.get(run.id) ?? null : null));
}

function toView(run: RunSummary, location: RunLocation | null): ActiveRunView {
  if (!location) {
    return {
      run,
      freshness: null,
      unavailableReason: null,
      position: null,
      remainingStops: null,
      nextStop: null,
      serverLateFlag: null,
    };
  }
  const { status, nextStop } = location;
  return {
    run,
    freshness: status,
    unavailableReason:
      status === "UNAVAILABLE" ? (run.locationSharing ? "NO_RECENT_POSITION" : "NOT_SHARING") : null,
    position: location.position,
    remainingStops: location.remainingStops,
    nextStop: nextStop && {
      studentId: nextStop.studentId,
      firstName: nextStop.firstName,
      lastName: nextStop.lastName,
      plannedTime: nextStop.plannedTime,
      // The server already sends null unless LIVE; this keeps a stray one from showing next to "Last seen".
      liveEstimate: status === "LIVE" ? nextStop.estimate : null,
    },
    serverLateFlag: null,
  };
}
