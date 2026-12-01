import { expect, test } from "@playwright/test";
import { signIn } from "./auth-helpers";
import { api, baseURL, found, refused } from "./transport-helpers";
import type { PlatformMetrics } from "../src/lib/api/adminMetrics";

// SCRUM-306: the admin's platform health screen against the real stack. The traffic is real requests and a real failed
// sign-in; nothing is faked with page.route. Other tests share this backend, so the numbers are only ever compared with
// what the screen's own answer says, never against absolute values. The backend runs on WeekdayE2eClock (weeks behind
// the browser), so uptime and the per-minute rate are not asserted.
const metricsAnswer = (r: { url(): string; status(): number }) => new URL(r.url()).pathname === "/api/admin/metrics" && r.status() === 200;
const en = (n: number) => n.toLocaleString("en-US");

test("the admin sees live numbers that include the e2e's own requests", async ({ browser }) => {
  const admin = await browser.newPage({ baseURL, viewport: { width: 1440, height: 900 } });
  const stranger = await browser.newPage({ baseURL });
  try {
    await signIn(admin, "ADMIN");
    const before = await api<PlatformMetrics>(admin, "get", "/api/admin/metrics");

    // Counted requests, and one failed sign-in with an unknown email (it cannot lock a seeded account).
    for (let n = 0; n < 3; n++) await api(admin, "get", "/api/auth/me");
    await refused(stranger, "post", "/api/auth/login", 401, { email: "nobody-306@e2e.invalid", password: "not-a-password" });

    await admin.goto("/admin");
    await expect(admin.getByRole("link", { name: /Open platform health$/ })).toHaveAttribute("href", "/admin/health");
    const shown = admin.waitForResponse(metricsAnswer);
    await admin.getByRole("navigation", { name: "Admin navigation" }).getByRole("link", { name: "Platform health", exact: true }).click();
    await expect(admin).toHaveURL(/\/admin\/health$/);
    const first = (await (await shown).json()) as PlatformMetrics;
    expect(first.requests.total).toBeGreaterThan(before.requests.total);
    expect(first.signIns.failed).toBeGreaterThan(before.signIns.failed);

    const tile = (card: string, label: string) => admin.getByRole("list", { name: card }).getByRole("listitem").filter({ has: admin.getByText(label, { exact: true }) });
    await expect(tile("Running time and load", "Requests")).toContainText(en(first.requests.total));
    await expect(tile("Sign-ins", "Failed sign-ins")).toContainText(en(first.signIns.failed));
    await expect(admin.getByRole("link", { name: /status page/ })).toHaveAttribute("href", "https://stats.uptimerobot.com/0oDCmNKnPa");
    await expect(admin.getByText(/kept in memory and start again from zero every time the backend restarts or is redeployed/)).toBeVisible();
    await expect(admin.getByText(/Counting started \d{1,2} [A-Z][a-z]{2} \d{4}, \d\d:\d\d/)).toBeVisible();

    // Refresh asks again, and the screen shows that answer.
    const again = admin.waitForResponse(metricsAnswer);
    await admin.getByRole("button", { name: "Refresh" }).click();
    const second = (await (await again).json()) as PlatformMetrics;
    await expect(tile("Running time and load", "Requests")).toContainText(en(second.requests.total));

    // A phone: the page never scrolls sideways and the button is a tap target.
    await admin.setViewportSize({ width: 375, height: 800 });
    const width = await admin.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
    expect(width.scroll).toBeLessThanOrEqual(width.client);
    expect(found(await admin.getByRole("button", { name: "Refresh" }).boundingBox(), "Refresh box").height).toBeGreaterThanOrEqual(44);
  } finally {
    await admin.close();
    await stranger.close();
  }
});

test("other roles cannot open platform health", async ({ browser }) => {
  const head = await browser.newPage({ baseURL });
  try {
    await signIn(head, "HEAD_OF_TRANSPORT");

    await head.goto("/admin/health");

    await expect(head).toHaveURL(/\/head-of-transport$/);
    await refused(head, "get", "/api/admin/metrics", 403);
  } finally {
    await head.close();
  }
});
