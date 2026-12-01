"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import { MotionConfig } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { EARLIEST_DAY, getTransportOverview, type TransportOverview } from "@/lib/api/adminTransport";
import { ApiError, ApiValidationError } from "@/lib/api/errors";
import { colors, darkTheme, sizing, spacing } from "@/styles/tokens";
import { formatDate, weekdayOf } from "./format";
import { OverviewRunsList } from "./OverviewRunsList";
import { TransportOverviewSkeleton } from "./TransportOverviewSkeleton";

// Why a load failed, in the words the admin gets. Only the status decides, never the server's own text.
type Failure = "signedOut" | "denied" | "busy" | "other";

const FAILURE_TEXT: Record<Failure, string> = {
  signedOut: "Your session has ended. Please sign in again.",
  denied: "You don't have access to the transport overview.",
  busy: "Too many requests. Wait a moment, then try again.",
  other: "Couldn't load the transport overview. Please try again.",
};

function failureOf(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.status === 401) return "signedOut";
    if (error.status === 403) return "denied";
    if (error.status === 429) return "busy";
  }
  return "other";
}

const minTarget: CSSProperties = { minHeight: sizing.tapTarget };
const muted: CSSProperties = { color: darkTheme.text.secondary };

// One day of transport, read-only (SCRUM-276, docs/contracts/admin-transport-overview.md). Same load pattern as
// school-times/page.tsx; the day is "" for today, so the server's school day decides what today is.
export default function TransportPage() {
  const [selected, setSelected] = useState("");
  const [today, setToday] = useState<string | undefined>();
  const [overview, setOverview] = useState<TransportOverview | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | undefined>();
  const [dateError, setDateError] = useState<string | undefined>();
  const latest = useRef(0);
  const todayRef = useRef<string | undefined>(undefined);

  const load = useCallback(async (day: string) => {
    const mine = ++latest.current; // an older, slower answer must not replace a newer one
    setIsLoading(true);
    setFailure(undefined);
    setDateError(undefined);
    try {
      const answer = await getTransportOverview(day || undefined);
      if (mine !== latest.current) return;
      if (!day) {
        todayRef.current = answer.date;
        setToday(answer.date);
      }
      setOverview(answer);
    } catch (error) {
      if (mine !== latest.current) return;
      if (error instanceof ApiValidationError && error.errors.date) {
        setOverview(undefined);
        setDateError(error.errors.date);
      } else {
        // A failed Refresh keeps the last good rows of the same day under the alert; a failed change of day shows
        // only the alert, so the rows never sit under another day's name.
        setOverview((shown) => (shown && shown.date === (day || todayRef.current) ? shown : undefined));
        setFailure(failureOf(error));
        console.error("Transport overview failed:", error instanceof ApiError ? error.status : "no answer");
      }
    }
    if (mine === latest.current) setIsLoading(false);
  }, []);

  useEffect(() => {
    load(selected);
  }, [load, selected]);

  const goToday = () => (selected ? setSelected("") : load(""));
  const shown = isLoading ? undefined : overview;
  const isToday = overview !== undefined && overview.date === today;
  const states = { NOT_STARTED: 0, IN_PROGRESS: 0, FINISHED: 0 };
  for (const run of overview?.runs ?? []) if (run.state in states) states[run.state] += 1;

  return (
    <MotionConfig reducedMotion="user">
      <main className="mx-auto flex flex-col" style={{ padding: spacing.xl, gap: spacing.xl, maxWidth: sizing.liveScreenMaxWidth }}>
        <header>
          <p
            className="text-xs font-medium uppercase tracking-wider"
            style={{ color: colors.accent[300], marginBottom: spacing.xs }}
          >
            Operations
          </p>
          <h1 className="text-2xl font-semibold" style={{ color: darkTheme.text.primary }}>
            Transport
          </h1>
          <p className="text-sm" style={muted}>
            {overview ? formatDate(overview.date) : "How the day's runs are going."}
          </p>
        </header>

        <div className="flex flex-wrap items-start" style={{ gap: spacing.md }}>
          <Input
            label="Day"
            type="date"
            min={EARLIEST_DAY}
            max={today}
            value={selected || today || ""}
            // Until one load has said what today is, there is no "no future" limit to hold the picker to.
            disabled={today === undefined}
            error={dateError}
            style={minTarget}
            onChange={(event) => event.target.value && setSelected(event.target.value)}
          />
          {/* From sm up the buttons share a row with the field: level with the field itself, not with its label or its
              error message (label line + gap = 24px = mt-6). Below sm they wrap under it and need no offset. */}
          <Button variant="secondary" className="sm:mt-6" style={minTarget} onClick={goToday}>
            Today
          </Button>
          <Button
            variant="secondary"
            className="sm:mt-6"
            style={minTarget}
            onClick={() => (dateError ? goToday() : load(selected))}
          >
            Refresh
          </Button>
        </div>

        {/* Always in the page, so a screen reader is already listening when the text appears. */}
        <span className="sr-only" role="status">
          {isLoading ? "Loading transport…" : ""}
        </span>
        {isLoading && <TransportOverviewSkeleton />}

        {failure && (
          <div className="flex flex-col items-start" style={{ gap: spacing.sm }}>
            <p role="alert" style={{ color: colors.error[500] }}>
              {FAILURE_TEXT[failure]}
            </p>
            {overview && (
              <p className="text-sm" style={muted}>
                The figures below are from the last successful load.
              </p>
            )}
            {failure === "signedOut" && (
              <Link href="/login" className="text-sm font-medium underline" style={{ color: colors.primary[300] }}>
                Sign in
              </Link>
            )}
            {(failure === "other" || failure === "busy") && (
              <Button variant="secondary" style={minTarget} onClick={() => load(selected)}>
                Try again
              </Button>
            )}
          </div>
        )}

        {shown && shown.dayType === "HOLIDAY" && (
          <Card>
            <p style={{ color: darkTheme.text.primary }}>
              {["Saturday", "Sunday"].includes(weekdayOf(shown.date))
                ? `${weekdayOf(shown.date)}: no school, no runs.`
                : "School holiday: no runs."}
            </p>
          </Card>
        )}

        {shown && shown.dayType !== "HOLIDAY" && (
          <>
            {shown.dayType === "HALF_DAY" && (
              <p className="text-sm font-medium" style={{ color: colors.accent[300] }}>
                Half-day
              </p>
            )}
            <ul
              aria-label="Day figures"
              className="grid grid-cols-2 md:grid-cols-5"
              style={{ gap: spacing.md, padding: 0, margin: 0 }}
            >
              <Stat label="Students on routes" value={shown.studentsOnRoutes} note={isToday ? undefined : "on routes now"} />
              <Stat label="Picked up" value={shown.figures.pickedUp} />
              <Stat label="Dropped off" value={shown.figures.droppedOff} />
              <Stat label="Not present" value={shown.figures.notPresent} />
              <Stat label="Absent" value={shown.figures.absent} />
            </ul>
            <p className="text-xs" style={muted}>
              {isToday ? "students today, each counted once" : "students that day, each counted once"}
            </p>

            {shown.runs.length === 0 ? (
              <Card>
                <p style={{ color: darkTheme.text.primary }}>
                  {isToday
                    ? "No routes yet. Routes appear here once the head of transportation creates them."
                    : `No runs were made on ${formatDate(shown.date)}.`}
                </p>
              </Card>
            ) : (
              <>
                <p className="text-sm" style={muted}>
                  {states.NOT_STARTED} not started · {states.IN_PROGRESS} in progress · {states.FINISHED} finished
                </p>
                <Card>
                  <OverviewRunsList caption={`Runs for ${formatDate(shown.date)}`} runs={shown.runs} />
                </Card>
              </>
            )}
          </>
        )}
      </main>
    </MotionConfig>
  );
}

function Stat({ label, value, note }: { label: string; value: number; note?: string }) {
  return (
    <li className="list-none">
      <Card style={{ padding: spacing.md }}>
        <p className="text-xs font-medium" style={muted}>
          {label}
        </p>
        <p className="text-2xl font-semibold" style={{ color: darkTheme.text.primary }}>
          {value}
        </p>
        {note && (
          <p className="text-xs" style={muted}>
            {note}
          </p>
        )}
      </Card>
    </li>
  );
}
