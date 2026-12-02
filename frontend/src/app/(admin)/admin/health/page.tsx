"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { MotionConfig } from "framer-motion";
import { AdminCardSkeleton } from "@/components/admin/AdminCardSkeleton";
import { failureOf, failureTexts, type Failure } from "@/components/admin/adminFailure";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { getPlatformMetrics, type PlatformMetrics } from "@/lib/api/adminMetrics";
import { ApiError } from "@/lib/api/errors";
import { colors, darkTheme, sizing, spacing } from "@/styles/tokens";
import { availabilityOf, formatCount, formatShare, formatSince, formatUptime, perMinute } from "./format";

const FAILURE_TEXT = failureTexts("platform health");

const REFRESH_MS = 30_000;
const STATUS_PAGE = "https://stats.uptimerobot.com/0oDCmNKnPa";
const minTarget: CSSProperties = { minHeight: sizing.tapTarget };
const muted: CSSProperties = { color: darkTheme.text.secondary };
const orNoData = (text: string | null) => text ?? "no data yet";

// Refresh and Try again stay focusable while a load is on its way (aria-disabled, not disabled: a disabled button
// drops the keyboard focus); the click is answered by the load already on its way.
const busy = (isLoading: boolean) => ({
  style: minTarget,
  "aria-disabled": isLoading,
  className: "aria-disabled:opacity-50 aria-disabled:cursor-not-allowed",
});

// Whether the platform is healthy, read-only (SCRUM-306, docs/contracts/admin-metrics.md). The numbers are the
// backend's own, in memory since it started. No colours on them: each rate sits beside its raw count instead.
export default function HealthPage() {
  // The numbers and the moment they were read, together: the durations are worked out at that moment, so the screen
  // only changes when a load answers (a re-render never moves them under the raw counts).
  const [loaded, setLoaded] = useState<{ metrics: PlatformMetrics; at: Date } | undefined>();
  const [isLoading, setIsLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | undefined>();
  const inFlight = useRef(false); // never two requests at once, from the button, the timer or the tab coming back
  const stopped = useRef(false); // after a 401 or 403 nothing will change by itself; a Refresh that works resumes
  const lastAttempt = useRef(0);

  // `background` is the timer and the tab coming back: they must not disable Refresh, or the keyboard focus resting
  // on it would be thrown to the top of the page every 30 s. Only a load the admin asked for (and the first) does.
  const load = useCallback(async (background = false) => {
    if (inFlight.current) {
      if (!background) setIsLoading(true); // the click is answered by the load already on its way
      return;
    }
    inFlight.current = true;
    lastAttempt.current = Date.now();
    if (!background) setIsLoading(true);
    try {
      setLoaded({ metrics: await getPlatformMetrics(), at: new Date() });
      setFailure(undefined);
      stopped.current = false;
    } catch (error) {
      const why = failureOf(error);
      stopped.current = why === "signedOut" || why === "denied";
      setFailure(why); // the last good numbers stay on screen under the alert
      console.error("Platform health failed:", error instanceof ApiError ? error.status : error);
    }
    inFlight.current = false;
    setIsLoading(false);
  }, []);

  useEffect(() => {
    load();
    const tick = setInterval(() => {
      if (!document.hidden && !stopped.current) load(true);
    }, REFRESH_MS);
    // Timers are throttled in a hidden tab, so on return ask at once, but only if the last attempt began a tick ago.
    const onVisible = () => {
      if (!document.hidden && !stopped.current && Date.now() - lastAttempt.current >= REFRESH_MS) load(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  const { metrics, at: updated } = loaded ?? {};

  return (
    <MotionConfig reducedMotion="user">
      <main className="mx-auto flex flex-col" style={{ padding: spacing.xl, gap: spacing.xl, maxWidth: sizing.liveScreenMaxWidth }}>
        <header className="flex flex-wrap items-start justify-between" style={{ gap: spacing.md }}>
          <div>
            <p
              className="text-xs font-medium uppercase tracking-wider"
              style={{ color: colors.accent[300], marginBottom: spacing.xs }}
            >
              Monitoring
            </p>
            <h1 className="text-2xl font-semibold" style={{ color: darkTheme.text.primary }}>
              Platform health
            </h1>
            <p className="text-sm" style={muted}>
              Requests, response time, failures, sign-in problems and email delivery.
            </p>
          </div>
          <div className="flex flex-col items-start" style={{ gap: spacing.xs }}>
            <Button variant="secondary" {...busy(isLoading)} onClick={() => load()}>
              Refresh
            </Button>
            {updated && (
              <p className="text-xs" style={muted}>
                Last updated {updated.toLocaleTimeString("en-GB")}
              </p>
            )}
          </div>
        </header>

        {/* Always in the page, so a screen reader is already listening when the text appears. */}
        <span className="sr-only" role="status">
          {isLoading && !metrics ? "Loading platform health…" : ""}
        </span>
        {isLoading && !metrics && <AdminCardSkeleton />}

        {failure && (
          <div className="flex flex-col items-start" style={{ gap: spacing.sm }}>
            <p role="alert" style={{ color: colors.error[500] }}>
              {FAILURE_TEXT[failure]}
            </p>
            {metrics && (
              <p className="text-sm" style={muted}>
                The numbers below are from the last successful load.
              </p>
            )}
            {failure === "signedOut" && (
              <Link href="/login" className="text-sm font-medium underline" style={{ color: colors.primary[300] }}>
                Sign in
              </Link>
            )}
            {(failure === "other" || failure === "busy") && (
              <Button variant="secondary" {...busy(isLoading)} onClick={() => load()}>
                Try again
              </Button>
            )}
          </div>
        )}

        {metrics && updated && <Numbers metrics={metrics} elapsed={updated.getTime() - Date.parse(metrics.since)} />}
      </main>
    </MotionConfig>
  );
}

// `elapsed` is how long the backend had been up when the numbers were read, on this device's clock; under a minute (or
// negative, a clock behind the backend's) there is no rate.
function Numbers({ metrics, elapsed }: { metrics: PlatformMetrics; elapsed: number }) {
  const { requests, signIns, notifications } = metrics;
  const p95 = requests.p95Millis === null ? null : `${requests.p95Millis} ms`;
  const errorShare = formatShare(requests.errorRate, "ceil");
  return (
    <>
      <p className="text-sm" style={muted}>
        These numbers are kept in memory and start again from zero every time the backend restarts or is redeployed.
        Counting started {formatSince(metrics.since)}. How long it has been up is worked out on this device&apos;s
        clock.
      </p>

      <Group title="Running time and load">
        <Tile label="Backend up for" value={formatUptime(elapsed)} />
        <Tile label="Requests" value={formatCount(requests.total)} />
        <Tile
          label="Requests per minute"
          value={orNoData(perMinute(requests.total, elapsed))}
          note="average since the backend started"
        />
      </Group>

      <Group title="Responses">
        <Tile
          label="Response time (p95)"
          value={orNoData(p95)}
          note={p95 && `over the latest ${formatCount(requests.latencySample)} ${requests.latencySample === 1 ? "request" : "requests"}`}
        />
        <Tile
          label="Server errors"
          value={formatCount(requests.serverErrors)}
          note={errorShare === null ? "error rate: no data yet" : `${errorShare} of requests`}
        />
        <Tile
          label="Availability"
          value={orNoData(formatShare(availabilityOf(requests.errorRate), "floor"))}
          note={
            <>
              requests answered without a server error.{" "}
              <a
                href={STATUS_PAGE}
                target="_blank"
                rel="noopener noreferrer"
                className="underline"
                style={{ color: colors.primary[300] }}
              >
                Uptime over days: the public status page<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </>
          }
        />
        <Tile label="Turned away (429)" value={formatCount(requests.tooManyRequests)} note="too many requests" />
      </Group>

      <Group title="Sign-ins">
        <Tile label="Failed sign-ins" value={formatCount(signIns.failed)} note="includes wrong or expired codes" />
        <Tile label="Lockouts" value={formatCount(signIns.lockouts)} />
      </Group>

      <Group title="Email notifications">
        <Tile label="Sent" value={formatCount(notifications.sent)} />
        <Tile label="Failed" value={formatCount(notifications.failed)} />
        <Tile label="Success rate" value={orNoData(formatShare(notifications.successRate, "floor"))} />
      </Group>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className="text-lg font-semibold" style={{ color: darkTheme.text.primary, marginBottom: spacing.md }}>
        {title}
      </h2>
      <ul aria-label={title} className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: spacing.md, padding: 0, margin: 0 }}>
        {children}
      </ul>
    </Card>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note?: ReactNode }) {
  return (
    <li className="list-none min-w-0">
      <p className="text-xs font-medium" style={muted}>
        {label}
      </p>
      <p className="text-2xl font-semibold break-words" style={{ color: darkTheme.text.primary }}>
        {value}
      </p>
      {note && (
        <p className="text-xs break-words" style={muted}>
          {note}
        </p>
      )}
    </li>
  );
}
