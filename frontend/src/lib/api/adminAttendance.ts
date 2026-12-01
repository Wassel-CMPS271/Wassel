// SCRUM-277: the admin's attendance and audit reads, written from docs/contracts/attendance.md. These call
// the head of transportation's own endpoints directly:
//
//   GET /api/head-of-transport/attendance        -> AttendancePage (AttendanceRow[])
//   GET /api/head-of-transport/attendance/audit  -> AuditPage (AuditEntry[])
//
// Hashem is widening both (same URLs, same filters, same limits) to also allow ADMIN; until that backend PR
// merges, an admin gets a 403 here live. The admin screen calls these two functions the same way
// adminTransport.ts already calls the admin's own transport-overview endpoint.
//
// Read-only. `from` and `to` are required, both inclusive, at most 62 days apart; `studentId` and `routeId`
// are optional and combinable; `page` is 0-based (default 0), `size` is 1-200 (default 50). An unknown or
// other-school `studentId`/`routeId` is a 404, never an empty page.

import { request } from "./client";
import { attendanceRangeErrors, type AttendanceRange } from "./attendance";
import { isSchoolDate } from "./absences";
import { isMoment, isRecord } from "./shape";

export type AttendanceStatus = "NOT_PRESENT" | "PICKED_UP" | "DROPPED_OFF";
export type AttendanceDirection = "MORNING" | "AFTERNOON";

// `name` is null when the route has been deleted (attendance.md "Deleted routes"); its id is kept and can
// still be filtered on, but a deleted route's own id is a 404 as a filter.
export interface AttendanceRouteRef {
  id: string;
  name: string | null;
}

export interface AttendanceStudentRef {
  id: string;
  firstName: string;
  lastName: string;
}

// AttendanceRow (attendance.md "AttendanceRow"): a ChildAttendance plus runId, route and student.
export interface AttendanceRow {
  runId: string;
  date: string;
  direction: AttendanceDirection;
  route: AttendanceRouteRef;
  student: AttendanceStudentRef;
  status: AttendanceStatus;
  notPresentAt: string | null;
  pickedUpAt: string | null;
  droppedOffAt: string | null;
}

// AuditEntry (attendance.md "AuditEntry"): one recorded confirmation, never changed, so a correction is two
// entries. `at` is when the server recorded it, never the phone's own clock (attendance.md "Known limits").
export interface AuditEntry {
  id: string;
  at: string;
  status: AttendanceStatus;
  runId: string;
  date: string;
  direction: AttendanceDirection;
  route: AttendanceRouteRef;
  student: AttendanceStudentRef;
}

// AttendancePage / AuditPage (attendance.md "AttendancePage and AuditPage"): `total` is the count across
// every page, read together with `items`, so a tap recorded in between can't make them disagree.
export interface Paged<T> {
  from: string;
  to: string;
  page: number;
  size: number;
  total: number;
  items: T[];
}

export interface AttendanceQuery extends AttendanceRange {
  studentId?: string;
  routeId?: string;
  page?: number;
  size?: number;
}

// attendanceRangeErrors (shared with the parent's screen, lib/api/attendance.ts) plus "no dates after
// today". `today` is the caller's school day (the admin screen's own state, read from
// GET /api/admin/transport-overview, same as adminTransport.ts); omitted, this is exactly
// attendanceRangeErrors, which is all getAttendancePage/getAuditPage below can check on their own.
export function adminAttendanceRangeErrors(range: AttendanceRange, today?: string): Record<string, string> {
  const errors = attendanceRangeErrors(range);
  if (today !== undefined) {
    if (!errors.from && range.from > today) errors.from = "Choose a date that isn't in the future.";
    if (!errors.to && range.to > today) errors.to = "Choose a date that isn't in the future.";
  }
  return errors;
}

function rangeOrThrow(range: AttendanceRange): void {
  if (Object.keys(attendanceRangeErrors(range)).length) throw new Error("Invalid attendance date range");
}

function queryStringOf(query: AttendanceQuery): string {
  const params = new URLSearchParams({ from: query.from, to: query.to });
  if (query.studentId) params.set("studentId", query.studentId);
  if (query.routeId) params.set("routeId", query.routeId);
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.size !== undefined) params.set("size", String(query.size));
  return params.toString();
}

function parseRoute(value: unknown): AttendanceRouteRef {
  if (!isRecord(value) || typeof value.id !== "string" || (value.name !== null && typeof value.name !== "string")) {
    throw new Error("Invalid attendance route");
  }
  return value as unknown as AttendanceRouteRef;
}

function parseStudentRef(value: unknown): AttendanceStudentRef {
  if (
    !isRecord(value) || typeof value.id !== "string" ||
    typeof value.firstName !== "string" || typeof value.lastName !== "string"
  ) {
    throw new Error("Invalid attendance student");
  }
  return value as unknown as AttendanceStudentRef;
}

const STATUSES: AttendanceStatus[] = ["NOT_PRESENT", "PICKED_UP", "DROPPED_OFF"];
const DIRECTIONS: AttendanceDirection[] = ["MORNING", "AFTERNOON"];

function parseRow(value: unknown): AttendanceRow {
  if (
    !isRecord(value) || typeof value.runId !== "string" || !isSchoolDate(String(value.date)) ||
    !DIRECTIONS.includes(value.direction as AttendanceDirection) ||
    !STATUSES.includes(value.status as AttendanceStatus) ||
    !["notPresentAt", "pickedUpAt", "droppedOffAt"].every((k) => value[k] === null || isMoment(value[k]))
  ) {
    throw new Error("Invalid attendance row");
  }
  return { ...value, route: parseRoute(value.route), student: parseStudentRef(value.student) } as unknown as AttendanceRow;
}

function parseAuditEntry(value: unknown): AuditEntry {
  if (
    !isRecord(value) || typeof value.id !== "string" || !isMoment(value.at) ||
    !STATUSES.includes(value.status as AttendanceStatus) ||
    typeof value.runId !== "string" || !isSchoolDate(String(value.date)) ||
    !DIRECTIONS.includes(value.direction as AttendanceDirection)
  ) {
    throw new Error("Invalid audit entry");
  }
  return { ...value, route: parseRoute(value.route), student: parseStudentRef(value.student) } as unknown as AuditEntry;
}

function parsePage<T>(body: unknown, parseItem: (value: unknown) => T): Paged<T> {
  if (
    !isRecord(body) || !isSchoolDate(String(body.from)) || !isSchoolDate(String(body.to)) ||
    typeof body.page !== "number" || typeof body.size !== "number" || typeof body.total !== "number" ||
    !Array.isArray(body.items)
  ) {
    throw new Error("Invalid attendance page");
  }
  return { ...body, items: body.items.map(parseItem) } as unknown as Paged<T>;
}

export async function getAttendancePage(query: AttendanceQuery): Promise<Paged<AttendanceRow>> {
  rangeOrThrow(query);
  const body = await request<unknown>(`/api/head-of-transport/attendance?${queryStringOf(query)}`);
  return parsePage(body, parseRow);
}

export async function getAuditPage(query: AttendanceQuery): Promise<Paged<AuditEntry>> {
  rangeOrThrow(query);
  const body = await request<unknown>(`/api/head-of-transport/attendance/audit?${queryStringOf(query)}`);
  return parsePage(body, parseAuditEntry);
}
