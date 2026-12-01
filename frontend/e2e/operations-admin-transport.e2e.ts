import { expect, test } from "@playwright/test";
import { credentials, signIn } from "./auth-helpers";
import { api, baseURL, childrenOf, cleanup, createRoute, driverByEmail, driverPage, found, headRun, morningRun, testDay } from "./transport-helpers";
import type { TransportOverview } from "../src/lib/api/adminTransport";

// SCRUM-276: the admin's transport overview against the real stack. The head's route and the driver's taps are real
// API calls; nothing is faked with page.route. The server's clock is the suite's Monday (WeekdayE2eClock).
const ROUTE = "Admin overview e2e";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The day `days` before the suite's day: its ISO date and the words the screen uses for it. */
function daysBefore(days: number): { iso: string; words: string } {
  const [year, month, day] = testDay.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day - days));
  return {
    iso: date.toISOString().slice(0, 10),
    words: `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`,
  };
}

test("the admin follows a real run on the transport overview, and a day with no school or no runs says so", async ({ browser }) => {
  const head = await browser.newPage({ baseURL });
  const parent = await browser.newPage({ baseURL });
  const admin = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } }); // the table shows from xl up
  const driver = await driverPage(browser);
  let routeId: string | undefined;
  let runId: string | undefined;
  let passed = false;
  try {
    await signIn(head, "HEAD_OF_TRANSPORT");
    await signIn(parent, "PARENT");
    await signIn(admin, "ADMIN");
    await signIn(driver, "DRIVER");
    const { lea, jad } = await childrenOf(parent);
    routeId = await createRoute(head, ROUTE, await driverByEmail(head, credentials().accounts.DRIVER), [lea.studentId, jad.studentId]);
    const row = (direction: "Morning" | "Afternoon") => admin.getByRole("row").filter({ hasText: ROUTE }).filter({ hasText: direction });
    const day = admin.getByLabel("Day", { exact: true });

    // Nobody has opened the day: the overview lists the route as not started and writes nothing.
    await admin.goto("/admin");
    await admin.getByRole("navigation", { name: "Admin navigation" }).getByRole("link", { name: "Transport", exact: true }).click();
    await expect(admin).toHaveURL(/\/admin\/transport$/);
    await expect(row("Morning")).toContainText("Not started");
    await expect(row("Afternoon")).toContainText("Not started");
    await expect(day).toHaveValue(testDay);
    await expect(day).toHaveAttribute("max", testDay);
    await expect(day).toHaveAttribute("min", "2020-01-01");

    // The driver starts the morning run and confirms two students.
    runId = await morningRun(driver, routeId);
    await api(driver, "post", `/api/driver/runs/${runId}/start`);
    await api(driver, "put", `/api/driver/runs/${runId}/students/${lea.studentId}/confirmation`, 200, { status: "PICKED_UP" });
    await api(driver, "put", `/api/driver/runs/${runId}/students/${jad.studentId}/confirmation`, 200, { status: "NOT_PRESENT" });

    const refreshed = admin.waitForResponse(r => new URL(r.url()).pathname === "/api/admin/transport-overview" && r.status() === 200);
    await admin.getByRole("button", { name: "Refresh" }).click();
    await refreshed;
    await expect(row("Morning")).toContainText("In progress");
    const counts = (await headRun(head, runId)).counts;
    // The route is the row header, so a column's cell is one place before its header.
    const columns = await admin.getByRole("columnheader").allTextContents();
    const cellOf = (column: string) => {
      const at = columns.indexOf(column);
      expect(at, `column ${column}`).toBeGreaterThan(0);
      return row("Morning").getByRole("cell").nth(at - 1);
    };
    await expect(cellOf("Picked up")).toHaveText(String(counts.pickedUp));
    await expect(cellOf("Not present")).toHaveText(String(counts.notPresent));
    expect(counts).toMatchObject({ pickedUp: 1, notPresent: 1 });
    await expect(row("Afternoon")).toContainText("Not started");

    // The figures on screen are the head's totals row for the day, and the admin's JSON row is the head's row.
    const totals = (await api<{ days: { pickedUp: number; notPresent: number; absent: number }[] }>(head, "get", `/api/head-of-transport/transport-totals?from=${testDay}&to=${testDay}`)).days[0];
    const figures = admin.getByRole("list", { name: "Day figures" });
    await expect(figures.getByRole("listitem").filter({ hasText: "Picked up" })).toContainText(String(totals.pickedUp));
    await expect(figures.getByRole("listitem").filter({ hasText: "Absent" })).toContainText(String(totals.absent));
    const overview = await api<TransportOverview>(admin, "get", "/api/admin/transport-overview");
    expect(found(overview.runs.find(r => r.route.id === routeId && r.direction === "MORNING"), "admin row").counts).toEqual(counts);

    // A Saturday and a past day nobody opened, both derived from the suite's day.
    const saturday = daysBefore(2);
    const wednesday = daysBefore(5);
    await day.fill(saturday.iso);
    await expect(admin.getByText("Saturday: no school, no runs.")).toBeVisible();
    await day.fill(wednesday.iso);
    await expect(admin.getByText(`No runs were made on ${wednesday.words}.`)).toBeVisible();

    // Back to today with the button (a click that must send a request when the page was elsewhere), then a phone:
    // the page never scrolls sideways, the controls and the nav links are 44px tall, and every run's state is on
    // screen as a card.
    const back = admin.waitForResponse(r => new URL(r.url()).pathname === "/api/admin/transport-overview" && r.status() === 200);
    await admin.getByRole("button", { name: "Today" }).click();
    await back;
    await expect(day).toHaveValue(testDay);
    await admin.setViewportSize({ width: 375, height: 800 });
    const width = await admin.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(width.scroll).toBeLessThanOrEqual(width.client);
    for (const name of ["Refresh", "Today"]) {
      expect(found(await admin.getByRole("button", { name }).boundingBox(), `${name} box`).height).toBeGreaterThanOrEqual(44);
    }
    expect(found(await admin.getByRole("navigation", { name: "Admin navigation" }).getByRole("link", { name: "Transport", exact: true }).boundingBox(), "nav link box").height).toBeGreaterThanOrEqual(44);
    const card = admin.getByRole("list", { name: /^Runs for/ }).getByRole("listitem").filter({ hasText: ROUTE }).filter({ hasText: "Morning" });
    await expect(card).toBeVisible();
    await expect(card).toContainText("In progress");
    await expect(card.getByText("Still waiting")).toBeVisible();
    passed = true;
  } finally {
    await cleanup({ head, routes: [{ id: routeId, runId }], drivers: [driver], contexts: [head, parent, admin, driver], passed });
  }
});
