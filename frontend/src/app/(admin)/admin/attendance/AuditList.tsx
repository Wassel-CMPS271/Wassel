import type { CSSProperties } from "react";
import type { AuditEntry } from "@/lib/api/adminAttendance";
import { colors, darkTheme, radius, spacing } from "@/styles/tokens";

const STATUS_LABEL: Record<AuditEntry["status"], string> = {
  NOT_PRESENT: "Not present",
  PICKED_UP: "Picked up",
  DROPPED_OFF: "Dropped off",
};

const directionOf = (row: AuditEntry) => (row.direction === "MORNING" ? "Morning" : "Afternoon");

// "Time recorded by the server" (SCRUM-277 decision): never the phone's own clock — for a tap replayed
// from an offline phone (SCRUM-263) this is the sync time, not when the driver actually tapped.
function recordedAt(value: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Beirut", dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

const headerCell: CSSProperties = {
  padding: `${spacing.sm} ${spacing.md} ${spacing.sm} 0`,
  color: darkTheme.text.secondary,
  textAlign: "left",
};

const bodyCell: CSSProperties = {
  padding: `${spacing.sm} ${spacing.md} ${spacing.sm} 0`,
  borderTop: `1px solid ${darkTheme.surface.cardBorder}`,
  color: darkTheme.text.primary,
  verticalAlign: "top",
};

const COLUMNS = ["Student", "Time recorded by the server", "Status", "Date", "Run", "Route"];

// Same two-layout pattern as AttendanceList.tsx. A correction is never collapsed: each recorded tap is its
// own row, so a corrected status shows as two entries, newest first (attendance.md "Order").
export function AuditList({ caption, rows }: { caption: string; rows: AuditEntry[] }) {
  return (
    <>
      <ul aria-label={caption} className="xl:hidden flex flex-col" style={{ gap: spacing.md, padding: 0, margin: 0 }}>
        {rows.map((row) => (
          <li
            key={row.id}
            className="list-none"
            style={{ padding: spacing.md, borderRadius: radius.md, backgroundColor: darkTheme.surface.recede, border: `1px solid ${darkTheme.surface.cardBorder}` }}
          >
            <p className="font-medium" style={{ color: darkTheme.text.primary }}>
              {row.student.firstName} {row.student.lastName}
            </p>
            <p className="text-sm" style={{ color: darkTheme.text.secondary, marginTop: spacing.xs }}>
              {row.date} · {directionOf(row)} · {row.route.name ?? "Deleted route"}
            </p>
            <p className="text-sm font-medium" style={{ color: darkTheme.text.primary, marginTop: spacing.xs }}>
              {STATUS_LABEL[row.status]}
            </p>
            <p className="text-sm" style={{ color: darkTheme.text.secondary, marginTop: spacing.xs }}>
              Time recorded by the server: {recordedAt(row.at)}
            </p>
          </li>
        ))}
      </ul>

      <div
        role="region"
        aria-label={`${caption}, table`}
        tabIndex={0}
        className="hidden xl:block overflow-x-auto focus-visible:outline focus-visible:outline-2"
        style={{ outlineColor: colors.primary[400] }}
      >
        <table className="w-full text-sm" style={{ borderCollapse: "collapse" }}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {COLUMNS.map((name) => (
                <th key={name} scope="col" className="font-medium" style={headerCell}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className="font-medium text-left" style={bodyCell}>
                  {row.student.firstName} {row.student.lastName}
                </th>
                <td style={bodyCell}>{recordedAt(row.at)}</td>
                <td style={bodyCell}>{STATUS_LABEL[row.status]}</td>
                <td style={bodyCell}>{row.date}</td>
                <td style={bodyCell}>{directionOf(row)}</td>
                <td style={bodyCell}>{row.route.name ?? "Deleted route"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
