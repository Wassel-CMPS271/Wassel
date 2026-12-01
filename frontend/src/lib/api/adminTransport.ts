// Admin transport overview (SCRUM-276), written from docs/contracts/admin-transport-overview.md.
//
//   GET /api/admin/transport-overview?date=  -> TransportOverview (today when date is omitted)
//
// Read-only. A date after today, or before EARLIEST_DAY, is a 400 with { errors: { date } } (ApiValidationError). Dates are
// "YYYY-MM-DD" in the school's day (Asia/Beirut), times of day "HH:mm", moments ISO-8601 UTC.

import { request } from "./client";
import type { DayType, RunSummary } from "./runs";

// The earliest day the server answers for; an earlier one is a 400 on `date` (contract, "Query").
export const EARLIEST_DAY = "2020-01-01";

// The totals row of the day (transport-totals.md "Figures"). Each student counts once a day, so it is
// not the sum of the rows.
export interface DayFigures {
  runs: number;
  runsFinished: number;
  pickedUp: number;
  droppedOff: number;
  notPresent: number;
  absent: number;
}

// A row is identified by route.id + direction: the admin gets no run id, date or location sharing.
export type OverviewRun = Omit<RunSummary, "id" | "date" | "locationSharing">;

export interface TransportOverview {
  date: string;
  dayType: DayType;
  studentsOnRoutes: number; // the roster now, whatever date was asked
  figures: DayFigures;
  runs: OverviewRun[];
}

// The answer is checked for the parts the screen reads, so a malformed body is an error here (the screen's "try
// again") and never a crash while it renders.
function isRow(row: unknown): row is OverviewRun {
  const run = row as Partial<OverviewRun> | null;
  return (
    typeof run === "object" && run !== null && typeof run.state === "string" && typeof run.direction === "string" &&
    typeof run.route === "object" && run.route !== null && typeof run.vehicle === "object" && run.vehicle !== null &&
    typeof run.driver === "object" && run.driver !== null && typeof run.counts === "object" && run.counts !== null
  );
}

function isOverview(body: unknown): body is TransportOverview {
  const overview = body as Partial<TransportOverview> | null;
  return (
    typeof overview === "object" && overview !== null && typeof overview.date === "string" &&
    typeof overview.dayType === "string" && typeof overview.studentsOnRoutes === "number" &&
    typeof overview.figures === "object" && overview.figures !== null &&
    Array.isArray(overview.runs) && overview.runs.every(isRow)
  );
}

export async function getTransportOverview(date?: string): Promise<TransportOverview> {
  const query = date === undefined ? "" : `?date=${encodeURIComponent(date)}`;
  const body = await request<unknown>(`/api/admin/transport-overview${query}`);
  if (!isOverview(body)) throw new Error("The transport overview answer has an unexpected shape");
  return body;
}
