"use client";

// One of today's runs on the live control screen (SCRUM-274/SCRUM-301): route, direction, driver, plus the
// "Reassign driver" trigger. An IN_PROGRESS run also shows remaining stops, the next stop and freshness. A
// NOT_STARTED run has none of that yet (there's nothing to poll): it shows a plain "Not started" label and
// the roster size instead, never a GPS-freshness word or a live-estimate word. Planned time and the live
// estimate are always two separate labelled items — the contract forbids comparing them, so this never
// prints a combined "late" status, and when there is no estimate it says why in plain words instead of
// guessing one.

import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { RunSummary } from "@/lib/api/runs";
import { darkTheme, iconSize, sizing, spacing } from "@/styles/tokens";
import { FreshnessStatus } from "./FreshnessStatus";
import { formatClockTime, runLabel, type ActiveRunView } from "./liveRuns";

export interface RunControlRowProps {
  view: ActiveRunView;
  onReassign: () => void;
  // When /runs/locations last answered, set only while it is failing: the freshness and the estimate are
  // then the last answer's and may be out of date, so neither is shown as live.
  positionsNotRefreshingSince?: Date | null;
}

// arrivesAt is a UTC moment; formatted in the school's own zone so it reads the same way as plannedTime
// ("HH:mm"), whatever the viewer's own time zone is.
function formatArrival(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Beirut",
  }).format(new Date(iso));
}

// The reasons the contract allows for a missing estimate (docs/contracts/runs.md): never a made-up time,
// and never a comparison with plannedTime. LIVE with no estimate means the next stop itself has no pin (a
// fresh fix with nothing to route to); it must never read like "no position yet" next to a Live badge.
// UNAVAILABLE's two reasons match FreshnessStatus's own wording, so the row and the badge never disagree.
function noEstimateReason(view: ActiveRunView): string {
  if (view.freshness === "LIVE") return "next stop has no map pin";
  if (view.freshness === "STALE") return "position too old";
  if (view.freshness === "UNAVAILABLE") {
    return view.unavailableReason === "NOT_SHARING" ? "driver not sharing" : "no recent position";
  }
  return "no position yet"; // freshness null: no location row at all yet
}

// Progress, exactly as the contract defines it per direction (docs/contracts/runs.md, "Progress, as the
// screens show it"): morning counts pickedUp of students (absent included, since a confirmed-absent stop
// counts as done); afternoon counts droppedOff of students minus absent (everyone is PICKED_UP at the
// school gate, so pickedUp alone says nothing about afternoon progress). This is how a reassignment leaves
// confirmations untouched: the new driver's row shows the same counts the old driver had just made. A
// NOT_STARTED run has made no confirmations at all, so a "Picked up 0 of N" line would read like live
// progress; the roster size (`counts.students`) is shown instead.
function progressLabel(run: RunSummary): string {
  const { counts, direction, state } = run;
  if (state === "NOT_STARTED") {
    return `${counts.students} student${counts.students === 1 ? "" : "s"}`;
  }
  return direction === "MORNING"
    ? `Picked up ${counts.pickedUp} of ${counts.students}`
    : `Dropped off ${counts.droppedOff} of ${counts.students - counts.absent}`;
}

// The "Not started" mark (SCRUM-301): a hollow square, distinct from every FreshnessStatus shape (filled
// dot, hollow ring, slashed circle, paused bars, dash) so it never reads as a GPS state by its shape alone,
// and from darkTheme.text.secondary like FreshnessStatus's own neutral states, never a new color. Decorative
// (aria-hidden): "Not started" is the text that carries the meaning.
function NotStartedMark() {
  return (
    <svg aria-hidden="true" focusable="false" width={iconSize.status} height={iconSize.status} viewBox="0 0 12 12">
      <rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="none" stroke={darkTheme.text.secondary} strokeWidth="1.5" />
    </svg>
  );
}

function LabelledItem({ label, value }: { label: string; value: string }) {
  return (
    <p className="text-sm" style={{ color: darkTheme.text.secondary }}>
      <span className="font-medium" style={{ color: darkTheme.text.primary }}>
        {label}
      </span>{" "}
      {value}
    </p>
  );
}

function remainingStopsLabel(remainingStops: number | null): string {
  if (remainingStops === null) return "Stops unknown";
  if (remainingStops === 0) return "All stops done";
  return `${remainingStops} stop${remainingStops === 1 ? "" : "s"} left`;
}

export function RunControlRow({ view, onReassign, positionsNotRefreshingSince = null }: RunControlRowProps) {
  const { run, nextStop, remainingStops } = view;
  const notStarted = run.state === "NOT_STARTED";
  const notRefreshing = positionsNotRefreshingSince !== null;
  // The remaining stops and the next stop come from the same /locations answer as the freshness, so while
  // it isn't refreshing they are labelled with its time instead of reading as current. A NOT_STARTED run
  // has neither section at all, so this never applies to it.
  const asOf = positionsNotRefreshingSince ? `(as of ${formatClockTime(positionsNotRefreshingSince)})` : null;
  const liveEstimate = notRefreshing ? null : (nextStop?.liveEstimate ?? null);

  return (
    <li>
      <Card className="flex flex-col" style={{ gap: spacing.md }}>
        <div
          className="flex flex-col md:flex-row md:items-start md:justify-between"
          style={{ gap: spacing.md }}
        >
          <div className="flex flex-col" style={{ gap: spacing.xs }}>
            {/* The route's two runs share its name and either can be active first, so the direction is
                part of the heading itself — not only the line below — or two in-progress rows for one
                route would announce as the same thing. */}
            <h3 className="text-lg font-semibold" style={{ color: darkTheme.text.primary }}>
              {runLabel(run)}
            </h3>
            <p className="text-sm" style={{ color: darkTheme.text.secondary }}>
              {run.driver.firstName} {run.driver.lastName} · {progressLabel(run)}
            </p>
          </div>

          <div className="flex items-center flex-wrap" style={{ gap: spacing.md }}>
            {notStarted ? (
              <span
                className="inline-flex items-center text-sm font-medium"
                style={{ gap: spacing.xs, color: darkTheme.text.secondary }}
              >
                <NotStartedMark />
                Not started
              </span>
            ) : (
              <FreshnessStatus
                freshness={view.freshness}
                unavailableReason={view.unavailableReason}
                ageSeconds={view.position?.ageSeconds ?? null}
                notRefreshingSince={positionsNotRefreshingSince}
              />
            )}
            <Button
              variant="secondary"
              onClick={onReassign}
              style={{ minHeight: sizing.tapTarget }}
              aria-label={`Reassign driver for ${runLabel(run)}`}
            >
              Reassign driver
            </Button>
          </div>
        </div>

        {!notStarted && (
          <div className="flex flex-col md:flex-row md:items-start" style={{ gap: spacing.md }}>
            <p className="text-sm flex-shrink-0" style={{ color: darkTheme.text.secondary, minWidth: sizing.runStatColumn }}>
              {remainingStopsLabel(remainingStops)}
              {asOf && ` ${asOf}`}
            </p>

            {nextStop && (
              <div className="flex flex-col" style={{ gap: spacing.xs }}>
                <p className="text-sm font-medium" style={{ color: darkTheme.text.primary }}>
                  Next stop: {nextStop.firstName} {nextStop.lastName}
                  {asOf && ` ${asOf}`}
                </p>
                <div className="flex flex-col sm:flex-row sm:flex-wrap" style={{ gap: spacing.sm }}>
                  {nextStop.plannedTime && <LabelledItem label="Planned" value={nextStop.plannedTime} />}
                  {liveEstimate ? (
                    <LabelledItem label="Live estimate" value={`about ${formatArrival(liveEstimate.arrivesAt)}`} />
                  ) : (
                    <p className="text-sm" style={{ color: darkTheme.text.muted }}>
                      No live estimate: {notRefreshing ? "positions not refreshing" : noEstimateReason(view)}.
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </li>
  );
}
