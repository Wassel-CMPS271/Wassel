"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, Dispatch, KeyboardEvent, ReactNode, SetStateAction } from "react";
import Link from "next/link";
import { MotionConfig } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { EARLIEST_DAY, getTransportOverview } from "@/lib/api/adminTransport";
import {
  adminAttendanceRangeErrors, getAttendancePage, getAuditPage,
  type AttendanceQuery, type Paged,
} from "@/lib/api/adminAttendance";
import { schoolToday } from "@/lib/api/absences";
import { ApiError, ApiValidationError } from "@/lib/api/errors";
import { colors, darkTheme, radius, sizing, spacing } from "@/styles/tokens";
import { AttendanceList } from "./AttendanceList";
import { AuditList } from "./AuditList";
import { ExportPanel } from "./ExportPanel";
import { Pager } from "./Pager";
import { RangeForm, type RouteOption } from "./RangeForm";
import { Skeleton } from "./Skeleton";

// The page size is fixed (SCRUM-277 decision): the admin screen never offers a size control, only paging
// at 50 (the contract's default), matching the limits Hashem is widening HEAD_OF_TRANSPORT's own
// attendance endpoints to also allow ADMIN on (same URLs, same filters, same limits).
const SIZE = 50;
const minTarget: CSSProperties = { minHeight: sizing.tapTarget };
const muted: CSSProperties = { color: darkTheme.text.secondary };

type Tab = "attendance" | "audit";
type Failure = "signedOut" | "denied" | "busy" | "notFound" | "other";

function failureOf(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.status === 401) return "signedOut";
    if (error.status === 403) return "denied";
    if (error.status === 404) return "notFound";
    if (error.status === 429) return "busy";
  }
  return "other";
}

interface QueryState<T> {
  data: Paged<T> | null;
  loading: boolean;
  failure: Failure | undefined;
  // A 400 the client itself didn't already catch (attendanceRangeErrors agrees, but the server still
  // refused from/to): handed to the shared date fields instead of shown here.
  rejected: boolean;
}

function defaultRange(today: string): { from: string; to: string } {
  const start = new Date(`${today}T12:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 6);
  return { from: start.toISOString().slice(0, 10), to: today };
}

// Fetches one tab's page of records the first time it becomes active, and again whenever the shared
// range/route filter or that tab's own page changes while it is active. A tab never visited never fetches,
// so switching to it the first time is the one case where the switch itself is a new request; switching
// back needs nothing changed to refetch too (no caching layer — same "ask the server again" rule as
// adminTransport.ts's Refresh). reloadToken lets Try again repeat the same query without anything else
// changing.
function useRecordsQuery<T>(
  fetcher: (query: AttendanceQuery) => Promise<Paged<T>>,
  active: boolean,
  range: { from: string; to: string },
  routeId: string,
  page: number,
  today: string | undefined,
  reloadToken: number,
  onRejected: (errors: Record<string, string | undefined>) => void,
): QueryState<T> {
  const [state, setState] = useState<QueryState<T>>({ data: null, loading: true, failure: undefined, rejected: false });
  const latest = useRef(0);

  useEffect(() => {
    if (!active || today === undefined || !range.from || !range.to) return;
    const mine = ++latest.current;
    setState({ data: null, loading: true, failure: undefined, rejected: false });
    fetcher({ from: range.from, to: range.to, routeId: routeId || undefined, page, size: SIZE })
      .then((data) => {
        if (mine === latest.current) setState({ data, loading: false, failure: undefined, rejected: false });
      })
      .catch((error: unknown) => {
        if (mine !== latest.current) return;
        if (error instanceof ApiValidationError && (error.errors.from || error.errors.to)) {
          onRejected({ from: error.errors.from, to: error.errors.to });
          setState({ data: null, loading: false, failure: undefined, rejected: true });
        } else {
          setState({ data: null, loading: false, failure: failureOf(error), rejected: false });
        }
      });
  }, [fetcher, active, range.from, range.to, routeId, page, today, reloadToken, onRejected]);

  return state;
}

// Admin attendance and audit (SCRUM-277, docs/contracts/attendance.md): one page, two tabs, over a
// validated date range with an optional route filter, plus a CSV export of the day totals for the same
// range. Calls the head of transportation's own endpoints directly (adminAttendance.ts, transportTotals.ts)
// the same way adminTransport.ts already calls the admin's own transport-overview endpoint; until
// Hashem's PR widens them to also allow ADMIN, every one of these calls gets a 403 live.
export default function AttendancePage() {
  const [tab, setTab] = useState<Tab>("attendance");
  const attendanceTabRef = useRef<HTMLButtonElement>(null);
  const auditTabRef = useRef<HTMLButtonElement>(null);

  const [today, setToday] = useState<string | undefined>(undefined);
  const [routes, setRoutes] = useState<RouteOption[]>([]);
  const [routesStatus, setRoutesStatus] = useState<"loading" | "ready" | "error">("loading");

  const [draft, setDraft] = useState({ from: "", to: "" });
  const [range, setRange] = useState({ from: "", to: "" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [routeId, setRouteId] = useState("");

  const [attendancePage, setAttendancePage] = useState(0);
  const [auditPage, setAuditPage] = useState(0);
  const [attendanceReload, setAttendanceReload] = useState(0);
  const [auditReload, setAuditReload] = useState(0);

  const initialized = useRef(false);

  // Learns the server's school day and the route list once, the same way adminTransport.ts's screen
  // does: an admin can't call the head-only route list, so the overview is the only route source it has
  // (admin-transport-overview.md never lists a deleted route, so this never offers one as a filter).
  useEffect(() => {
    getTransportOverview()
      .then((overview) => {
        setToday(overview.date);
        const seen = new Map<string, string>();
        for (const run of overview.runs) seen.set(run.route.id, run.route.name ?? run.route.id);
        setRoutes(Array.from(seen, ([id, name]) => ({ id, name })));
        setRoutesStatus("ready");
      })
      .catch(() => {
        // The screen still works without the filter; "today" falls back to the browser's own read of the
        // school's clock so the range can still default and the no-future-dates rule still has a value.
        setToday(schoolToday());
        setRoutesStatus("error");
      });
  }, []);

  useEffect(() => {
    if (today === undefined || initialized.current) return;
    initialized.current = true;
    const next = defaultRange(today);
    setDraft(next);
    setRange(next);
  }, [today]);

  function applyRange() {
    const errors = adminAttendanceRangeErrors(draft, today);
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;
    setRange({ ...draft });
    setAttendancePage(0);
    setAuditPage(0);
  }

  function changeRoute(id: string) {
    setRouteId(id);
    setAttendancePage(0);
    setAuditPage(0);
  }

  const onRangeRejected = useCallback((errors: Record<string, string | undefined>) => {
    setFieldErrors(errors);
  }, []);

  const attendance = useRecordsQuery(
    getAttendancePage, tab === "attendance", range, routeId, attendancePage, today, attendanceReload, onRangeRejected,
  );
  const audit = useRecordsQuery(
    getAuditPage, tab === "audit", range, routeId, auditPage, today, auditReload, onRangeRejected,
  );

  const rangeInvalid = Object.keys(fieldErrors).some((key) => fieldErrors[key]);

  function handleTabKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next: Tab = tab === "attendance" ? "audit" : "attendance";
    setTab(next);
    (next === "attendance" ? attendanceTabRef : auditTabRef).current?.focus();
  }

  function renderPanel<T>(
    kind: Tab,
    query: QueryState<T>,
    page: number,
    setPage: Dispatch<SetStateAction<number>>,
    list: ReactNode,
    retry: () => void,
  ) {
    const label = kind === "attendance" ? "attendance" : "audit";
    return (
      <>
        {/* Always in the page (frontend/CLAUDE.md "a screen reader is already listening"), text toggles. */}
        <span className="sr-only" role="status">{query.loading ? `Loading ${label}…` : ""}</span>
        {query.loading && <Skeleton />}
        {!query.loading && query.rejected && (
          <p className="text-sm" style={muted}>Fix the date range above to see records.</p>
        )}
        {!query.loading && !query.rejected && query.failure && (
          <div className="flex flex-col items-start" style={{ gap: spacing.sm }}>
            <p role="alert" style={{ color: colors.error[500] }}>
              {query.failure === "signedOut" ? "Your session has ended. Please sign in again." :
                query.failure === "denied" ? "You don't have access to attendance records." :
                query.failure === "busy" ? "Too many requests. Wait a moment, then try again." :
                query.failure === "notFound" ? "That route no longer exists or isn't in your school." :
                `Couldn't load ${label} records. Please try again.`}
            </p>
            {query.failure === "signedOut" && (
              <Link href="/login" className="text-sm font-medium underline" style={{ color: colors.primary[300] }}>
                Sign in
              </Link>
            )}
            {query.failure === "notFound" && (
              <Button variant="secondary" style={minTarget} onClick={() => changeRoute("")}>
                Clear route filter
              </Button>
            )}
            {(query.failure === "busy" || query.failure === "other") && (
              <Button variant="secondary" style={minTarget} onClick={retry}>
                Try again
              </Button>
            )}
          </div>
        )}
        {!query.loading && !query.rejected && !query.failure && query.data && query.data.total === 0 && (
          <p style={{ color: darkTheme.text.primary }}>
            Nothing was recorded between {range.from} and {range.to}.
          </p>
        )}
        {!query.loading && !query.rejected && !query.failure && query.data && query.data.total > 0 && (
          <>
            {list}
            <Pager
              page={page} size={SIZE} total={query.data.total}
              onPrevious={() => setPage((value) => Math.max(0, value - 1))}
              onNext={() => setPage((value) => value + 1)}
            />
          </>
        )}
      </>
    );
  }

  const tabStyle = (active: boolean): CSSProperties => ({
    ...minTarget,
    padding: `0 ${spacing.md}`,
    borderRadius: radius.full,
    color: active ? colors.accent[300] : darkTheme.text.secondary,
    backgroundColor: active ? darkTheme.interactive.activeBg : "transparent",
    outlineColor: colors.primary[400],
  });

  return (
    <MotionConfig reducedMotion="user">
      <main className="mx-auto flex flex-col" style={{ padding: spacing.xl, gap: spacing.xl, maxWidth: sizing.liveScreenMaxWidth }}>
        <header>
          <p className="text-xs font-medium uppercase tracking-wider" style={{ color: colors.accent[300], marginBottom: spacing.xs }}>
            Operations
          </p>
          <h1 className="text-2xl font-semibold" style={{ color: darkTheme.text.primary }}>
            Attendance
          </h1>
          <p className="text-sm" style={muted}>
            Attendance, pickup/drop-off audit, and day-totals export for a date range.
          </p>
        </header>

        <RangeForm
          from={draft.from} to={draft.to}
          onFromChange={(value) => setDraft((previous) => ({ ...previous, from: value }))}
          onToChange={(value) => setDraft((previous) => ({ ...previous, to: value }))}
          fieldErrors={fieldErrors}
          onApply={applyRange}
          disabled={today === undefined}
          minDate={EARLIEST_DAY}
          maxDate={today}
          routeId={routeId}
          onRouteChange={changeRoute}
          routes={routes}
          routesStatus={routesStatus}
        />

        <div role="tablist" aria-label="Records" className="flex" style={{ gap: spacing.sm }}>
          <button
            ref={attendanceTabRef} role="tab" id="attendance-tab" aria-selected={tab === "attendance"}
            aria-controls="attendance-panel" tabIndex={tab === "attendance" ? 0 : -1}
            className="text-sm font-medium focus-visible:outline focus-visible:outline-2"
            style={tabStyle(tab === "attendance")}
            onClick={() => setTab("attendance")} onKeyDown={handleTabKey}
          >
            Attendance
          </button>
          <button
            ref={auditTabRef} role="tab" id="audit-tab" aria-selected={tab === "audit"}
            aria-controls="audit-panel" tabIndex={tab === "audit" ? 0 : -1}
            className="text-sm font-medium focus-visible:outline focus-visible:outline-2"
            style={tabStyle(tab === "audit")}
            onClick={() => setTab("audit")} onKeyDown={handleTabKey}
          >
            Audit
          </button>
        </div>

        <div
          role="tabpanel" id="attendance-panel" aria-labelledby="attendance-tab" hidden={tab !== "attendance"}
          className="flex flex-col" style={{ gap: spacing.md }}
        >
          {renderPanel(
            "attendance", attendance, attendancePage, setAttendancePage,
            <AttendanceList caption={`Attendance, ${range.from} to ${range.to}`} rows={attendance.data?.items ?? []} />,
            () => setAttendanceReload((value) => value + 1),
          )}
        </div>
        <div
          role="tabpanel" id="audit-panel" aria-labelledby="audit-tab" hidden={tab !== "audit"}
          className="flex flex-col" style={{ gap: spacing.md }}
        >
          {renderPanel(
            "audit", audit, auditPage, setAuditPage,
            <AuditList caption={`Audit, ${range.from} to ${range.to}`} rows={audit.data?.items ?? []} />,
            () => setAuditReload((value) => value + 1),
          )}
        </div>

        <ExportPanel range={range} disabled={today === undefined || rangeInvalid} />
      </main>
    </MotionConfig>
  );
}
