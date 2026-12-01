"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import type { AttendanceRange } from "@/lib/api/attendance";
import { ApiError } from "@/lib/api/errors";
import { exportTransportTotals } from "@/lib/api/transportTotals";
import { colors, darkTheme, sizing, spacing } from "@/styles/tokens";

type ExportState = "idle" | "busy" | "done" | "failed";
type Failure = "signedOut" | "denied" | "busy" | "other";

function failureOf(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.status === 401) return "signedOut";
    if (error.status === 403) return "denied";
    if (error.status === 429) return "busy";
  }
  return "other";
}

const FAILURE_TEXT: Record<Failure, string> = {
  signedOut: "Your session has ended. Please sign in again.",
  denied: "You don't have access to this export.",
  busy: "Too many requests. Wait a moment, then try again.",
  other: "Couldn't download the file. Please try again.",
};

const minTarget = { minHeight: sizing.tapTarget };

// Downloaded the same way for every browser: an object URL on a temporary, invisible <a download>.
function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

// The admin's CSV download (SCRUM-277 decision): day totals only, for the whole school, whatever route
// filter is set on the lists above — the export endpoint takes no route or student filter (transport-totals.md).
export function ExportPanel({ range, disabled }: { range: AttendanceRange; disabled: boolean }) {
  const [state, setState] = useState<ExportState>("idle");
  const [fileName, setFileName] = useState<string | undefined>();
  const [failure, setFailure] = useState<Failure | undefined>();

  async function download() {
    setState("busy");
    setFailure(undefined);
    try {
      const file = await exportTransportTotals(range);
      downloadBlob(file.blob, file.fileName);
      setFileName(file.fileName);
      setState("done");
    } catch (error) {
      setFailure(failureOf(error));
      setState("failed");
    }
  }

  return (
    <Card className="flex flex-col items-start" style={{ gap: spacing.sm }}>
      <h2 className="text-lg font-semibold" style={{ color: darkTheme.text.primary }}>
        Download day totals (CSV)
      </h2>
      <p className="text-sm" style={{ color: darkTheme.text.secondary }}>
        One row per day in this range, plus a TOTAL row (runs, picked up, dropped off, not present, absent).
        This file always covers the whole school, even if a route filter is set above.
      </p>
      {disabled && (
        <p className="text-sm" style={{ color: darkTheme.text.muted }}>
          Fix the date range above before downloading.
        </p>
      )}
      <Button variant="secondary" style={minTarget} disabled={disabled || state === "busy"} onClick={download}>
        {state === "busy" ? "Preparing file…" : "Download CSV"}
      </Button>
      <span role="status" className="text-sm" style={{ color: darkTheme.text.secondary }}>
        {state === "busy" ? "Preparing file…" : state === "done" && fileName ? `Downloaded ${fileName}` : ""}
      </span>
      {state === "failed" && failure && (
        <div className="flex flex-col items-start" style={{ gap: spacing.sm }}>
          <p role="alert" style={{ color: colors.error[500] }}>
            {FAILURE_TEXT[failure]}
          </p>
          {(failure === "busy" || failure === "other") && (
            <Button variant="secondary" style={minTarget} onClick={download}>
              Try again
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}
