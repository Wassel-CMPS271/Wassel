import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "../../../../../../docs/contracts/samples/admin-transport-overview/overview.json";
import future from "../../../../../../docs/contracts/samples/admin-transport-overview/overview-future-date.json";
import type { TransportOverview } from "@/lib/api/adminTransport";
import TransportPage from "./page";

// fetch is stubbed at the network boundary; the page and lib/api/adminTransport.ts are real.
const TODAY = sample as TransportOverview;
type Reply = { status: number; body: unknown } | Promise<{ status: number; body: unknown }>;

let calls: string[];
function serve(handler: (url: string, n: number) => Reply) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string) => {
      calls.push(input);
      const { status, body } = await handler(input, calls.length);
      return { ok: status < 400, status, json: () => Promise.resolve(body) };
    }),
  );
}
const ok = (body: unknown): Reply => ({ status: 200, body });
const dayOf = (url: string) => new URL(url).searchParams.get("date");
const withDay = (date: string, patch: Partial<TransportOverview> = {}): TransportOverview => ({
  ...TODAY,
  date,
  ...patch,
});

let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  serve(() => ok(TODAY));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Lets every answer that is already on its way be handled before the next assertion.
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));

describe("the overview", () => {
  it("says it is loading until the answer comes", async () => {
    serve(() => new Promise(() => {}));
    render(<TransportPage />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading transport…");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows the figures, the state summary and one row per route and direction", async () => {
    render(<TransportPage />);

    expect(await screen.findByRole("heading", { name: "Transport" })).toBeInTheDocument();
    expect(screen.getByText("Monday 2 November 2026")).toBeInTheDocument();
    const stats = screen.getByRole("list", { name: "Day figures" });
    expect(within(stats).getByText("Students on routes").closest("li")).toHaveTextContent("37");
    expect(within(stats).getByText("Picked up").closest("li")).toHaveTextContent("9");
    expect(within(stats).getByText("Dropped off").closest("li")).toHaveTextContent("0");
    expect(within(stats).getByText("Not present").closest("li")).toHaveTextContent("1");
    expect(within(stats).getByText("Absent").closest("li")).toHaveTextContent("2");
    expect(screen.getByText("students today, each counted once")).toBeInTheDocument();
    expect(screen.getByText("3 not started · 1 in progress · 0 finished")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Runs for Monday 2 November 2026" })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(1 + 4);
  });

  it("gives every column a header and every row its route as the row header", async () => {
    render(<TransportPage />);
    await screen.findByRole("table");

    for (const name of ["Route", "Run", "Driver", "Vehicle", "State", "Picked up", "Dropped off", "Not present", "Absent", "Still waiting"]) {
      expect(screen.getAllByRole("columnheader", { name })).not.toHaveLength(0);
    }
    const hamraMorning = screen.getAllByRole("row")[1];
    expect(within(hamraMorning).getByRole("rowheader")).toHaveTextContent("Hamra north");
    expect(hamraMorning).toHaveTextContent("Morning");
    expect(hamraMorning).toHaveTextContent("Karim Haddad");
    expect(hamraMorning).toHaveTextContent("B 123456");
    expect(hamraMorning).toHaveTextContent("In progress");
  });

  it("counts the students still waiting without going below zero", async () => {
    serve(() =>
      ok(
        withDay("2026-11-02", {
          runs: [
            { ...TODAY.runs[0] }, // 12 - 1 absent - 9 picked up - 1 not present = 1
            { ...TODAY.runs[3] }, // afternoon, 25 - 1 absent - 0 dropped off - 0 = 24
            { ...TODAY.runs[0], counts: { students: 2, absent: 0, pickedUp: 5, droppedOff: 0, notPresent: 0 } },
          ],
        }),
      ),
    );
    render(<TransportPage />);
    await screen.findByRole("table");

    const waiting = screen.getAllByRole("row").slice(1).map((row) => within(row).getAllByRole("cell").at(-1)?.textContent);
    expect(waiting).toEqual(["1", "24", "0"]);
  });

  it("explains an empty school day today and an empty past day differently", async () => {
    serve((url) => ok(withDay(dayOf(url) ?? "2026-11-02", { runs: [] })));
    render(<TransportPage />);
    expect(await screen.findByText(/No routes yet\./)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-30" } });

    expect(await screen.findByText("No runs were made on Friday 30 October 2026.")).toBeInTheDocument();
    expect(screen.queryByText(/No routes yet\./)).not.toBeInTheDocument();
  });

  it("says a Saturday or Sunday is not a school day and hides the figures", async () => {
    serve(() => ok(withDay("2026-10-31", { dayType: "HOLIDAY", runs: [] })));
    render(<TransportPage />);

    expect(await screen.findByText("Saturday: no school, no runs.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Day figures" })).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("says a calendar holiday on a weekday is a school holiday", async () => {
    serve(() => ok(withDay("2026-11-04", { dayType: "HOLIDAY", runs: [] })));
    render(<TransportPage />);

    expect(await screen.findByText("School holiday: no runs.")).toBeInTheDocument();
  });

  it("marks a half-day and still lists its afternoon run", async () => {
    serve(() =>
      ok(withDay("2026-11-02", { dayType: "HALF_DAY", runs: [{ ...TODAY.runs[1], schoolTime: null }] })),
    );
    render(<TransportPage />);
    await screen.findByRole("table");

    expect(screen.getAllByRole("row")[1]).toHaveTextContent("Afternoon");
    expect(screen.getByText("Half-day")).toBeInTheDocument();
  });
});

describe("choosing the day", () => {
  it("limits the day picker to the server's today", async () => {
    render(<TransportPage />);

    const day = await screen.findByLabelText("Day");
    await waitFor(() => expect(day).toHaveAttribute("max", "2026-11-02"));
    expect(day).toHaveValue("2026-11-02");
  });

  it("asks for a past day and labels the roster as the roster now", async () => {
    serve((url) => ok(dayOf(url) ? withDay(dayOf(url) as string) : TODAY));
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-30" } });

    expect(await screen.findByText("Friday 30 October 2026")).toBeInTheDocument();
    expect(calls.at(-1)).toContain("?date=2026-10-30");
    expect(screen.getByText("on routes now")).toBeInTheDocument();
    expect(screen.getByText("students that day, each counted once")).toBeInTheDocument();
  });

  it("goes back to today with the Today button", async () => {
    serve((url) => ok(dayOf(url) ? withDay(dayOf(url) as string) : TODAY));
    render(<TransportPage />);
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-30" } });
    await screen.findByText("Friday 30 October 2026");

    fireEvent.click(screen.getByRole("button", { name: "Today" }));

    expect(await screen.findByText("Monday 2 November 2026")).toBeInTheDocument();
    expect(calls.at(-1)).not.toContain("date=");
  });

  it("shows the server's refusal of a future day under the field and clears the old data", async () => {
    serve((url) => (dayOf(url) ? { status: 400, body: future } : ok(TODAY)));
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2030-01-01" } });

    const day = screen.getByLabelText("Day");
    expect(await screen.findByText("The date must not be after today")).toBeInTheDocument();
    expect(day).toHaveAccessibleDescription("The date must not be after today");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Day figures" })).not.toBeInTheDocument();
  });

  it("ignores an answer that arrives after a newer request was made", async () => {
    let releaseOld: (value: { status: number; body: unknown }) => void = () => {};
    serve((url, n) =>
      n === 2 ? new Promise((resolve) => (releaseOld = resolve)) : ok(dayOf(url) ? withDay(dayOf(url) as string) : TODAY),
    );
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-28" } }); // slow
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-29" } }); // fast
    expect(await screen.findByText("Thursday 29 October 2026")).toBeInTheDocument();
    releaseOld({ status: 200, body: withDay("2026-10-28") });
    await settle();

    expect(screen.queryByText("Wednesday 28 October 2026")).not.toBeInTheDocument();
    expect(screen.getByText("Thursday 29 October 2026")).toBeInTheDocument();
  });

  it("ignores a failure that arrives after a newer request succeeded", async () => {
    let releaseOld: (value: { status: number; body: unknown }) => void = () => {};
    serve((url, n) =>
      n === 2 ? new Promise((resolve) => (releaseOld = resolve)) : ok(dayOf(url) ? withDay(dayOf(url) as string) : TODAY),
    );
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-28" } }); // slow, will fail
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-29" } }); // fast
    expect(await screen.findByText("Thursday 29 October 2026")).toBeInTheDocument();
    releaseOld({ status: 500, body: {} });
    await settle();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("holds the picker to the limits of the server: nothing before 2020, nothing after its today", async () => {
    render(<TransportPage />);

    // The upper limit is the server's own today, so wait for the overview to arrive before reading it.
    await screen.findByRole("table");
    const day = screen.getByLabelText("Day");
    expect(day).toHaveAttribute("min", "2020-01-01");
    await waitFor(() => expect(day).toHaveAttribute("max", "2026-11-02"));
  });

  it("goes to today when the Today button is pressed on today, and asks the server again", async () => {
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.click(screen.getByRole("button", { name: "Today" }));

    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).not.toContain("date=");
  });

  it("returns to today when Refresh is pressed after a refused day, and does not send the refused day again", async () => {
    serve((url) => (dayOf(url) ? { status: 400, body: future } : ok(TODAY)));
    render(<TransportPage />);
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2030-01-01" } });
    await screen.findByText("The date must not be after today");

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(calls.at(-1)).not.toContain("date=");
    expect(screen.queryByText("The date must not be after today")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Day")).toHaveValue("2026-11-02");
  });
});

describe("refreshing and failing", () => {
  it("asks again for the same day when Refresh is pressed", async () => {
    serve((url) => ok(dayOf(url) ? withDay(dayOf(url) as string) : TODAY));
    render(<TransportPage />);
    await screen.findByRole("table");
    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-30" } });
    await screen.findByText("Friday 30 October 2026");

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).toContain("?date=2026-10-30");
  });

  it("shows an alert with no server text and recovers on Try again", async () => {
    serve((_url, n) => (n === 1 ? { status: 500, body: { detail: "Private server diagnostic" } } : ok(TODAY)));
    render(<TransportPage />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load the transport overview. Please try again.");
    expect(alert).not.toHaveTextContent("Private");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(calls).toHaveLength(2);
  });

  it("drops the previous day's rows when the next request fails", async () => {
    serve((url) => (dayOf(url) ? { status: 500, body: {} } : ok(TODAY)));
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-30" } });

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("keeps every control at tap size, Try again included", async () => {
    serve(() => ({ status: 500, body: {} }));
    render(<TransportPage />);
    await screen.findByRole("alert");

    for (const name of ["Refresh", "Today", "Try again"]) {
      expect(screen.getByRole("button", { name })).toHaveStyle({ minHeight: "44px" });
    }
    expect(screen.getByLabelText("Day")).toHaveStyle({ minHeight: "44px" });
  });
});

describe("a first load that failed", () => {
  it("does not take the day for a past one once Try again works, and sets the picker's limit", async () => {
    serve((_url, n) => (n === 1 ? { status: 500, body: {} } : ok(TODAY)));
    render(<TransportPage />);
    await screen.findByRole("alert");
    // Nobody knows today yet, so the picker cannot be used and has no "no future" limit to hold.
    expect(screen.getByLabelText("Day")).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getByLabelText("Day")).toBeEnabled();
    expect(screen.getByLabelText("Day")).toHaveAttribute("max", "2026-11-02");
    expect(screen.getByText("students today, each counted once")).toBeInTheDocument();
    expect(screen.queryByText("students that day, each counted once")).not.toBeInTheDocument();
    expect(screen.queryByText("on routes now")).not.toBeInTheDocument();
  });

  it("says an empty today is today, not a day without runs", async () => {
    serve((_url, n) => (n === 1 ? { status: 500, body: {} } : ok(withDay("2026-11-02", { runs: [] }))));
    render(<TransportPage />);
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByText(/No routes yet\./)).toBeInTheDocument();
    expect(screen.queryByText(/No runs were made on/)).not.toBeInTheDocument();
  });

  it("asks the server again when Today is pressed, though the field already says today", async () => {
    serve((_url, n) => (n === 1 ? { status: 500, body: {} } : ok(TODAY)));
    render(<TransportPage />);
    await screen.findByRole("alert");

    fireEvent.click(screen.getByRole("button", { name: "Today" }));

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(calls).toHaveLength(2);
  });
});

describe("keeping what was shown when a refresh fails", () => {
  it("keeps the last good rows of the same day under the alert, and drops the note when it works again", async () => {
    serve((_url, n) => (n === 2 ? { status: 500, body: {} } : ok(TODAY)));
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the transport overview.");
    expect(screen.getByText("The figures below are from the last successful load.")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Day figures" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));

    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByText("The figures below are from the last successful load.")).not.toBeInTheDocument();
  });

  it("does not keep another day's rows when it was the change of day that failed", async () => {
    serve((url) => (dayOf(url) ? { status: 500, body: {} } : ok(TODAY)));
    render(<TransportPage />);
    await screen.findByRole("table");

    fireEvent.change(screen.getByLabelText("Day"), { target: { value: "2026-10-30" } });

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText("The figures below are from the last successful load.")).not.toBeInTheDocument();
  });
});

describe("saying why it failed", () => {
  it("tells a session that ended to sign in again, with no retry that cannot work", async () => {
    serve(() => ({ status: 401, body: {} }));
    render(<TransportPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Your session has ended. Please sign in again.");
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("tells a refused role so, with no retry", async () => {
    serve(() => ({ status: 403, body: { detail: "Access denied" } }));
    render(<TransportPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("You don't have access to the transport overview.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("asks to wait when the server is too busy, and offers Try again", async () => {
    serve(() => ({ status: 429, body: {} }));
    render(<TransportPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Too many requests. Wait a moment, then try again.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("logs the status of a failure, never the server's text", async () => {
    serve(() => ({ status: 503, body: { detail: "Private server diagnostic" } }));
    render(<TransportPage />);
    await screen.findByRole("alert");

    expect(consoleError).toHaveBeenCalledWith("Transport overview failed:", 503);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("Private");
  });
});

describe("an answer the screen did not expect", () => {
  it("lists a run in a state it does not know as Unknown and counts only the states it knows", async () => {
    serve(() => ok(withDay("2026-11-02", { runs: [...TODAY.runs, { ...TODAY.runs[0], state: "PAUSED" as never }] })));
    render(<TransportPage />);
    await screen.findByRole("table");

    expect(screen.getAllByText("Unknown").length).toBeGreaterThan(0);
    expect(screen.getByText("3 not started · 1 in progress · 0 finished")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the retry message, not a crash, for a body that is not an overview", async () => {
    serve(() => ok({ date: "2026-11-02", runs: null }));
    render(<TransportPage />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the transport overview.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows the retry message for an empty answer", async () => {
    serve(() => ok(null));
    render(<TransportPage />);

    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});

describe("what a screen reader and a phone get", () => {
  it("keeps its status region in the page and empty once loaded, so the next loading text is announced", async () => {
    render(<TransportPage />);
    expect(screen.getByRole("status")).toHaveTextContent("Loading transport…");

    await screen.findByRole("table");

    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(screen.getByRole("status")).toHaveTextContent("Loading transport…");
  });

  it("gives every run a card with its state and its counts, for a screen too narrow for the table", async () => {
    render(<TransportPage />);
    await screen.findByRole("table");

    const cards = within(screen.getByRole("list", { name: "Runs for Monday 2 November 2026" })).getAllByRole("listitem");

    expect(cards).toHaveLength(4);
    expect(cards[0]).toHaveTextContent("Hamra north · Morning");
    expect(cards[0]).toHaveTextContent("In progress");
    expect(cards[0]).toHaveTextContent("Karim Haddad · B 123456");
    for (const label of ["Picked up", "Dropped off", "Not present", "Absent", "Still waiting"]) {
      expect(within(cards[0]).getByText(label)).toBeInTheDocument();
    }
    expect(within(cards[0]).getByText("Still waiting").nextSibling).toHaveTextContent("1");
  });

  it("makes the table's scroll box reachable by keyboard and named", async () => {
    render(<TransportPage />);
    await screen.findByRole("table");

    const box = screen.getByRole("region", { name: "Runs for Monday 2 November 2026, table" });
    expect(box).toHaveAttribute("tabindex", "0");
    expect(within(box).getByRole("table")).toBeInTheDocument();
  });
});
