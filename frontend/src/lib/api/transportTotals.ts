// SCRUM-277: the admin's CSV download of the day totals for a date range. Written from
// docs/contracts/transport-totals.md "The export", which this reuses directly:
//
//   GET /api/head-of-transport/transport-totals/export?from=&to=  -> text/csv, an attachment
//
// Hashem is widening this endpoint (same URL, same limits) to also allow ADMIN; until that backend PR
// merges, an admin gets a 403 here live. Unlike the head of transportation's own screen, the admin form
// always requires both dates (the contract's "no parameters means today" default doesn't apply here), so
// the range is validated the same way as adminAttendance.ts before any request is made.
//
// request() can't be used for this: it always parses a 2xx body as JSON, and a CSV body would throw a
// SyntaxError that looks like a network failure. requestFile() reads it as a Blob instead.

import { requestFile } from "./client";
import { attendanceRangeErrors, type AttendanceRange } from "./attendance";

export interface TransportTotalsFile {
  blob: Blob;
  fileName: string;
}

// The contract's own name (transport-totals.md "The export"), used whenever Content-Disposition can't be
// read. The backend's CORS exposes only Retry-After today, so that's every call in local development
// (different origins); a deployment's same-origin /api proxy sees the real header instead.
function fallbackFileName(range: AttendanceRange): string {
  return `wassel-transport-${range.from}_${range.to}.csv`;
}

export async function exportTransportTotals(range: AttendanceRange): Promise<TransportTotalsFile> {
  if (Object.keys(attendanceRangeErrors(range)).length) throw new Error("Invalid attendance date range");
  const params = new URLSearchParams({ from: range.from, to: range.to });
  const { blob, fileName } = await requestFile(
    `/api/head-of-transport/transport-totals/export?${params.toString()}`,
  );
  return { blob, fileName: fileName ?? fallbackFileName(range) };
}
