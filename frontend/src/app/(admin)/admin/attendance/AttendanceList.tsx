import type { CSSProperties } from "react";
import type { AttendanceRow } from "@/lib/api/adminAttendance";
import { colors, darkTheme, radius, spacing } from "@/styles/tokens";

const STATUS_LABEL: Record<AttendanceRow["status"], string> = {
  NOT_PRESENT: "Not present",
  PICKED_UP: "Picked up",
  DROPPED_OFF: "Dropped off",
};

const directionOf = (row: AttendanceRow) => (row.direction === "MORNING" ? "Morning" : "Afternoon");

function formatMoment(value: string | null): string {
  return value
    ? new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Beirut", dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
    : "—";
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

const COLUMNS = ["Student", "Date", "Run", "Route", "Status", "Not present", "Picked up", "Dropped off"];
const MOMENT_FIELDS: { label: string; key: keyof AttendanceRow }[] = [
  { label: "Not present", key: "notPresentAt" },
  { label: "Picked up", key: "pickedUpAt" },
  { label: "Dropped off", key: "droppedOffAt" },
];

// Two layouts of the same rows, switched by CSS only (OverviewRunsList.tsx's pattern): one card per row
// below xl, and the table from xl up. Both are in the DOM, so a browser shows only one and a screen
// reader reads each row once.
export function AttendanceList({ caption, rows }: { caption: string; rows: AttendanceRow[] }) {
  return (
    <>
      <ul aria-label={caption} className="xl:hidden flex flex-col" style={{ gap: spacing.md, padding: 0, margin: 0 }}>
        {rows.map((row) => (
          <li
            key={`${row.runId}-${row.student.id}`}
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
            <dl className="flex flex-col text-sm" style={{ gap: spacing.xs, marginTop: spacing.sm }}>
              {MOMENT_FIELDS.map(({ label, key }) => (
                <div key={label} className="flex justify-between">
                  <dt style={{ color: darkTheme.text.secondary }}>{label}</dt>
                  <dd style={{ color: darkTheme.text.primary, margin: 0 }}>{formatMoment(row[key] as string | null)}</dd>
                </div>
              ))}
            </dl>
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
              <tr key={`${row.runId}-${row.student.id}`}>
                <th scope="row" className="font-medium text-left" style={bodyCell}>
                  {row.student.firstName} {row.student.lastName}
                </th>
                <td style={bodyCell}>{row.date}</td>
                <td style={bodyCell}>{directionOf(row)}</td>
                <td style={bodyCell}>{row.route.name ?? "Deleted route"}</td>
                <td style={bodyCell}>{STATUS_LABEL[row.status]}</td>
                <td style={bodyCell}>{formatMoment(row.notPresentAt)}</td>
                <td style={bodyCell}>{formatMoment(row.pickedUpAt)}</td>
                <td style={bodyCell}>{formatMoment(row.droppedOffAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
