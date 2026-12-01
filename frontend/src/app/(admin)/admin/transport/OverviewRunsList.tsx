import type { CSSProperties } from "react";
import type { OverviewRun } from "@/lib/api/adminTransport";
import type { RunState } from "@/lib/api/runs";
import { colors, darkTheme, radius, spacing } from "@/styles/tokens";

interface StateStyle {
  label: string;
  color: string;
}

const STATE_CONFIG: Record<RunState, StateStyle> = {
  NOT_STARTED: { label: "Not started", color: darkTheme.text.secondary },
  IN_PROGRESS: { label: "In progress", color: colors.success[500] },
  FINISHED: { label: "Finished", color: colors.primary[300] },
};

// A state this screen does not know (a newer server) still shows, as text, instead of breaking the page.
const UNKNOWN_STATE: StateStyle = { label: "Unknown", color: darkTheme.text.secondary };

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

// docs/contracts/admin-transport-overview.md "Shapes": the students neither absent, nor handled on this run
// (picked up in the morning, dropped off in the afternoon), nor not present. Never below 0.
function waitingOf({ direction, counts }: OverviewRun): number {
  const done = direction === "MORNING" ? counts.pickedUp : counts.droppedOff;
  return Math.max(0, counts.students - counts.absent - done - counts.notPresent);
}

const COLUMNS = ["Route", "Run", "Driver", "Vehicle", "State", "Picked up", "Dropped off", "Not present", "Absent", "Still waiting"];

const directionOf = (run: OverviewRun) => (run.direction === "MORNING" ? "Morning" : "Afternoon");

function StateLabel({ state }: { state: string }) {
  const { label, color } = STATE_CONFIG[state as RunState] ?? UNKNOWN_STATE;
  return (
    <span className="inline-flex items-center text-sm font-medium" style={{ gap: spacing.xs, color }}>
      <span
        aria-hidden="true"
        className="inline-block rounded-full"
        style={{ width: spacing.sm, height: spacing.sm, backgroundColor: color }}
      />
      {label}
    </span>
  );
}

// Two layouts of the same rows, switched by CSS only: one card per run below xl, where the ten columns do not fit
// next to the sidebar (State and the counts would be off-screen), and the table from xl up. In a browser only one of
// them is displayed, so a screen reader reads each run once.
export function OverviewRunsList({ caption, runs }: { caption: string; runs: OverviewRun[] }) {
  return (
    <>
      <ul aria-label={caption} className="xl:hidden flex flex-col" style={{ gap: spacing.md, padding: 0, margin: 0 }}>
        {runs.map((run) => (
          <li
            key={`${run.route.id}-${run.direction}`}
            className="list-none"
            style={{ padding: spacing.md, borderRadius: radius.md, backgroundColor: darkTheme.surface.recede, border: `1px solid ${darkTheme.surface.cardBorder}` }}
          >
            <div className="flex flex-wrap items-center justify-between" style={{ gap: spacing.sm }}>
              <p className="font-medium" style={{ color: darkTheme.text.primary }}>
                {run.route.name} · {directionOf(run)}
              </p>
              <StateLabel state={run.state} />
            </div>
            <p className="text-sm" style={{ color: darkTheme.text.secondary, marginTop: spacing.xs }}>
              {run.driver.firstName} {run.driver.lastName} · {run.vehicle.plateNumber}
            </p>
            <dl className="grid grid-cols-3 text-sm" style={{ gap: spacing.sm, marginTop: spacing.sm }}>
              {[
                ["Picked up", run.counts.pickedUp],
                ["Dropped off", run.counts.droppedOff],
                ["Not present", run.counts.notPresent],
                ["Absent", run.counts.absent],
                ["Still waiting", waitingOf(run)],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt style={{ color: darkTheme.text.secondary }}>{label}</dt>
                  <dd style={{ color: darkTheme.text.primary, margin: 0 }}>{value}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>

      {/* Never needed at xl, but if the table is ever wider than its card it scrolls here and can be reached by keyboard. */}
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
            {runs.map((run) => (
              <tr key={`${run.route.id}-${run.direction}`}>
                <th scope="row" className="font-medium text-left" style={bodyCell}>{run.route.name}</th>
                <td style={bodyCell}>{directionOf(run)}</td>
                <td style={bodyCell}>{run.driver.firstName} {run.driver.lastName}</td>
                <td style={bodyCell}>{run.vehicle.plateNumber}</td>
                <td style={bodyCell}><StateLabel state={run.state} /></td>
                <td style={bodyCell}>{run.counts.pickedUp}</td>
                <td style={bodyCell}>{run.counts.droppedOff}</td>
                <td style={bodyCell}>{run.counts.notPresent}</td>
                <td style={bodyCell}>{run.counts.absent}</td>
                <td style={bodyCell}>{waitingOf(run)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
