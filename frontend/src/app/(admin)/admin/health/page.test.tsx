import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import sample from "../../../../../../docs/contracts/samples/admin-metrics/metrics.json";
import type { PlatformMetrics } from "@/lib/api/adminMetrics";
import HealthPage from "./page";

// fetch is stubbed at the network boundary; the page and lib/api/adminMetrics.ts are real. The clock is fixed at
// 2h30 after the sample's `since`, and only Date and the interval are faked so the page's own timers can be driven.
const SAMPLE = sample as PlatformMetrics;
const NOW = Date.parse("2026-11-23T08:30:00Z");
const REFRESH = 30_000;
type Answer = { status: number; body: unknown };
type Reply = Answer | Promise<Answer>;

let calls: number;
function serve(handler: (n: number) => Reply) {
  calls = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      const { status, body } = await handler(++calls);
      return { ok: status < 400, status, json: () => Promise.resolve(body) };
    }),
  );
}
const ok = (body: unknown = SAMPLE): Reply => ({ status: 200, body });
const withTotal = (total: number): PlatformMetrics => ({ ...SAMPLE, requests: { ...SAMPLE.requests, total } });
const deferred = () => {
  let release: (answer: Answer) => void = () => {};
  const reply = new Promise<Answer>((resolve) => (release = resolve));
  return { reply, release };
};

let hidden = false;
let consoleError: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
  vi.setSystemTime(NOW);
  hidden = false;
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  serve(() => ok());
});
afterEach(() => {
  cleanup();
  delete (document as { hidden?: boolean }).hidden;
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Lets every answer that is already on its way be handled before the next assertion.
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
const advance = async (ms: number) => {
  await act(async () => void vi.advanceTimersByTime(ms));
  await settle();
};
const show = async () => {
  render(<HealthPage />);
  await settle();
};
const tile = (card: string, label: string) =>
  within(screen.getByRole("list", { name: card })).getByText(label, { exact: true }).closest("li") as HTMLElement;
const refresh = () => screen.getByRole("button", { name: "Refresh" });

describe("the numbers", () => {
  it("says it is loading until the answer comes", () => {
    serve(() => new Promise(() => {}));
    render(<HealthPage />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading platform health…");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows every number of the contract sample in its card", async () => {
    await show();

    expect(screen.getByRole("heading", { name: "Platform health", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(tile("Running time and load", "Backend up for")).toHaveTextContent("2 h 30 min");
    expect(tile("Running time and load", "Requests")).toHaveTextContent("1,250");
    expect(tile("Running time and load", "Requests per minute")).toHaveTextContent("8.3");
    expect(tile("Running time and load", "Requests per minute")).toHaveTextContent("average since the backend started");
    expect(tile("Responses", "Response time (p95)")).toHaveTextContent("180 ms");
    expect(tile("Responses", "Response time (p95)")).toHaveTextContent("over the latest 1,250 requests");
    expect(tile("Responses", "Server errors")).toHaveTextContent("5");
    expect(tile("Responses", "Server errors")).toHaveTextContent("0.4% of requests");
    expect(tile("Responses", "Availability")).toHaveTextContent("99.6%");
    expect(tile("Responses", "Availability")).toHaveTextContent("requests answered without a server error");
    expect(tile("Responses", "Turned away (429)")).toHaveTextContent("3");
    expect(tile("Sign-ins", "Failed sign-ins")).toHaveTextContent("14");
    expect(tile("Sign-ins", "Failed sign-ins")).toHaveTextContent("includes wrong or expired codes");
    expect(tile("Sign-ins", "Lockouts")).toHaveTextContent("1");
    expect(tile("Email notifications", "Sent")).toHaveTextContent("96");
    expect(tile("Email notifications", "Failed")).toHaveTextContent("4");
    expect(tile("Email notifications", "Success rate")).toHaveTextContent("96%");
  });

  it("says the numbers are in memory, when counting started, and that durations use this device's clock", async () => {
    await show();

    const note = screen.getByText(/kept in memory/);
    expect(note).toHaveTextContent("start again from zero every time the backend restarts or is redeployed");
    expect(note).toHaveTextContent(/Counting started 23 Nov 2026, \d\d:\d\d [A-Z+\w:-]+\./);
    expect(note).toHaveTextContent("this device's clock");
    expect(screen.getByText(/Last updated \d\d:\d\d:\d\d/)).toBeInTheDocument();
  });

  it("links to the public status page for uptime over days, and never calls its own duration uptime", async () => {
    await show();

    const link = screen.getByRole("link", { name: /status page/ });
    expect(link).toHaveAttribute("href", "https://stats.uptimerobot.com/0oDCmNKnPa");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAccessibleName(/opens in a new tab/);
    expect(tile("Running time and load", "Backend up for")).not.toHaveTextContent(/uptime/i);
    expect(screen.queryByRole("heading", { name: /uptime/i })).not.toBeInTheDocument();
  });

  it("shows 'no data yet' for every rate that cannot be worked out, never 0, NaN or a made-up percent", async () => {
    serve(() =>
      ok({
        since: new Date(NOW - 30_000).toISOString(),
        resetsOnRestart: true,
        requests: { total: 0, serverErrors: 0, errorRate: null, tooManyRequests: 0, p95Millis: null, latencySample: 0 },
        signIns: { failed: 0, lockouts: 0 },
        notifications: { sent: 0, failed: 0, successRate: null },
      }),
    );
    await show();

    expect(tile("Running time and load", "Backend up for")).toHaveTextContent("less than a minute");
    for (const [card, label] of [
      ["Running time and load", "Requests per minute"],
      ["Responses", "Response time (p95)"],
      ["Responses", "Availability"],
      ["Email notifications", "Success rate"],
    ]) {
      expect(tile(card, label)).toHaveTextContent("no data yet");
    }
    expect(tile("Responses", "Server errors")).toHaveTextContent("error rate: no data yet");
    expect(document.body.textContent).not.toMatch(/NaN|Infinity|undefined|%/);
  });

  it("treats a backend that started in this device's future as just started", async () => {
    serve(() => ok({ ...SAMPLE, since: new Date(NOW + 5 * 60_000).toISOString() }));
    await show();

    expect(tile("Running time and load", "Backend up for")).toHaveTextContent("less than a minute");
    expect(tile("Running time and load", "Requests per minute")).toHaveTextContent("no data yet");
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it("never reads 100% availability when there was a server error", async () => {
    serve(() => ok({ ...SAMPLE, requests: { ...SAMPLE.requests, total: 20_000, serverErrors: 1, errorRate: 0.00005 } }));
    await show();

    expect(tile("Responses", "Availability")).toHaveTextContent("99.99%");
    expect(tile("Responses", "Server errors")).toHaveTextContent("0.01% of requests");
  });
});

describe("the numbers, worked out when they were read", () => {
  it("says 1 request, not 1 requests, under the response time right after a restart", async () => {
    serve(() => ok({ ...SAMPLE, requests: { ...SAMPLE.requests, total: 1, latencySample: 1 } }));
    await show();

    expect(tile("Responses", "Response time (p95)")).toHaveTextContent("over the latest 1 request");
    expect(tile("Responses", "Response time (p95)")).not.toHaveTextContent("1 requests");
  });

  it("moves the running time on when a load answers, not by itself between loads", async () => {
    await show();
    expect(tile("Running time and load", "Backend up for")).toHaveTextContent("2 h 30 min");

    vi.setSystemTime(NOW + 10 * 60_000);
    await settle();
    expect(tile("Running time and load", "Backend up for")).toHaveTextContent("2 h 30 min");

    fireEvent.click(refresh());
    await settle();
    expect(tile("Running time and load", "Backend up for")).toHaveTextContent("2 h 40 min");
    expect(tile("Running time and load", "Requests per minute")).toHaveTextContent("7.8");
  });

  it("keeps the old numbers and the old running time under an alert, even when the clock has moved on", async () => {
    await show();
    vi.setSystemTime(NOW + 10 * 60_000);
    serve(() => ({ status: 500, body: {} }));

    fireEvent.click(refresh());
    await settle();

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(tile("Running time and load", "Backend up for")).toHaveTextContent("2 h 30 min");
    expect(tile("Running time and load", "Requests per minute")).toHaveTextContent("8.3");
  });
});

describe("refreshing", () => {
  it("fetches again on Refresh, keeps the numbers on screen meanwhile and takes one click at a time", async () => {
    await show();
    const second = deferred();
    serve(() => second.reply);

    fireEvent.click(refresh());
    await settle();

    expect(refresh()).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(refresh());
    expect(calls).toBe(1);
    expect(tile("Running time and load", "Requests")).toHaveTextContent("1,250");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();

    second.release({ status: 200, body: withTotal(1300) });
    await settle();

    expect(refresh()).toHaveAttribute("aria-disabled", "false");
    expect(tile("Running time and load", "Requests")).toHaveTextContent("1,300");
  });

  it("asks again every 30 seconds", async () => {
    await show();
    expect(calls).toBe(1);

    await advance(REFRESH);
    expect(calls).toBe(2);
    await advance(REFRESH);
    expect(calls).toBe(3);
  });

  it("sends nothing while the tab is hidden, and asks at once on return only when the numbers are 30 seconds old", async () => {
    await show();
    hidden = true;
    await advance(2 * REFRESH);
    expect(calls).toBe(1);

    hidden = false;
    fireEvent(document, new Event("visibilitychange"));
    await settle();
    expect(calls).toBe(2);

    hidden = true;
    await advance(10_000);
    hidden = false;
    fireEvent(document, new Event("visibilitychange"));
    await settle();
    expect(calls).toBe(2);
  });

  it("keeps the keyboard focus on Refresh when the 30 second poll runs, and only a click greys it out", async () => {
    await show();
    refresh().focus();
    const slow = deferred();
    serve(() => slow.reply);

    await advance(REFRESH);

    expect(calls).toBe(1);
    expect(refresh()).not.toBeDisabled();
    expect(refresh()).toHaveAttribute("aria-disabled", "false");
    expect(document.activeElement).toBe(refresh());

    fireEvent.click(refresh()); // the admin asks while the poll is on its way: one request still, and Refresh says so
    expect(calls).toBe(1);
    expect(refresh()).toHaveAttribute("aria-disabled", "true");
    expect(document.activeElement).toBe(refresh());

    slow.release({ status: 200, body: withTotal(1300) });
    await settle();
    expect(refresh()).toHaveAttribute("aria-disabled", "false");
    expect(tile("Running time and load", "Requests")).toHaveTextContent("1,300");
  });

  it("keeps the keyboard focus on Try again when the 30 second poll runs", async () => {
    await show();
    serve(() => ({ status: 500, body: {} }));
    fireEvent.click(refresh());
    await settle();
    const tryAgain = screen.getByRole("button", { name: "Try again" });
    tryAgain.focus();
    serve(() => new Promise(() => {}));

    await advance(REFRESH);

    expect(calls).toBe(1);
    expect(screen.getByRole("button", { name: "Try again" })).toHaveAttribute("aria-disabled", "false");
    expect(document.activeElement).toBe(tryAgain);
  });

  it("does not ask again at once when the tab comes back while the poll's own request is still on its way", async () => {
    await show();
    hidden = true;
    await advance(REFRESH); // hidden: the timer sends nothing
    serve(() => new Promise(() => {}));
    hidden = false;
    fireEvent(document, new Event("visibilitychange"));
    await settle();
    expect(calls).toBe(1); // the return asked once

    await advance(REFRESH); // the 30 s tick lands while that request is unanswered
    fireEvent(document, new Event("visibilitychange"));
    await settle();

    expect(calls).toBe(1);
  });

  it("never has two requests in flight", async () => {
    serve(() => new Promise(() => {}));
    render(<HealthPage />);

    await advance(3 * REFRESH);

    expect(calls).toBe(1);
  });

  it("stops asking, and listening for the tab coming back, once the page is gone", async () => {
    const { unmount } = render(<HealthPage />);
    await settle();
    unmount();

    await advance(2 * REFRESH);
    fireEvent(document, new Event("visibilitychange"));
    await settle();

    expect(calls).toBe(1);
  });
});

describe("a failed load", () => {
  const goodThenFail = async (status: number, body: unknown = {}) => {
    await show();
    serve(() => ({ status, body }));
    fireEvent.click(refresh());
    await settle();
  };

  it.each([
    [401, "Your session has ended. Please sign in again.", "Sign in"],
    [403, "You don't have access to platform health.", undefined],
    [429, "Too many requests. Wait a moment, then try again.", "Try again"],
    [500, "Couldn't load platform health. Please try again.", "Try again"],
  ])("%i keeps the last good numbers under the alert", async (status, text, action) => {
    await goodThenFail(status);

    expect(screen.getByRole("alert")).toHaveTextContent(text);
    expect(screen.getByText("The numbers below are from the last successful load.")).toBeInTheDocument();
    expect(tile("Running time and load", "Requests")).toHaveTextContent("1,250");
    expect(screen.queryByRole("link", { name: "Sign in" }) !== null).toBe(action === "Sign in");
    expect(screen.queryByRole("button", { name: "Try again" }) !== null).toBe(action === "Try again");
    if (action === "Sign in") expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("treats a body that is not a metrics answer as the generic failure", async () => {
    await goodThenFail(200, { hello: "world" });

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load platform health. Please try again.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("treats no answer at all as the generic failure", async () => {
    await show();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network down")));
    fireEvent.click(refresh());
    await settle();

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load platform health. Please try again.");
  });

  it("clears the alert when Try again succeeds", async () => {
    await goodThenFail(500);
    serve(() => ok(withTotal(1400)));

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(tile("Running time and load", "Requests")).toHaveTextContent("1,400");
  });

  it.each([401, 403])("a %i stops the 30 second asking, and a Refresh that works starts it again", async (status) => {
    await goodThenFail(status);
    expect(calls).toBe(1);

    await advance(3 * REFRESH);
    expect(calls).toBe(1);

    serve(() => ok());
    fireEvent.click(refresh());
    await settle();
    await advance(REFRESH);
    expect(calls).toBe(2);
  });

  it.each([429, 500])("a %i keeps asking every 30 seconds", async (status) => {
    await goodThenFail(status);

    for (let tick = 0; tick < 3; tick++) await advance(REFRESH); // one at a time: each answer must land first

    expect(calls).toBe(4);
  });

  it("logs what went wrong, not just that something did", async () => {
    await goodThenFail(200, { hello: "world" });

    expect(consoleError).toHaveBeenCalledWith("Platform health failed:", expect.objectContaining({ message: expect.stringContaining("unexpected shape") }));
    consoleError.mockClear();
    serve(() => ({ status: 503, body: {} }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();
    expect(consoleError).toHaveBeenCalledWith("Platform health failed:", 503);
  });

  it("treats a rate above 1 as a failed load, never as '-50%' availability", async () => {
    await show();
    serve(() => ok({ ...SAMPLE, requests: { ...SAMPLE.requests, errorRate: 1.5 } }));
    fireEvent.click(refresh());
    await settle();

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load platform health. Please try again.");
    expect(document.body.textContent).not.toContain("-50");
  });

  it("turns Try again into Sign in when a 500 is followed by a 401", async () => {
    await goodThenFail(500);
    serve(() => ({ status: 401, body: {} }));

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await settle();

    expect(screen.getByRole("alert")).toHaveTextContent("Your session has ended. Please sign in again.");
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
  });

  it("asks every 30 seconds again once a Refresh after a 401 fails with a 500 (only 401 and 403 stop it)", async () => {
    await goodThenFail(401);
    await advance(2 * REFRESH);
    expect(calls).toBe(1);

    serve(() => ({ status: 500, body: {} }));
    fireEvent.click(refresh());
    await settle();
    await advance(REFRESH);

    expect(calls).toBe(2);
  });

  it.each([401, 403])("does not ask when the tab comes back after a %i", async (status) => {
    await goodThenFail(status);
    hidden = true;
    await advance(REFRESH);
    hidden = false;
    fireEvent(document, new Event("visibilitychange"));
    await settle();

    expect(calls).toBe(1);
  });

  it("shows only the alert when the very first load fails", async () => {
    serve(() => ({ status: 500, body: {} }));
    await show();

    expect(screen.getByRole("alert")).toHaveTextContent("Couldn't load platform health. Please try again.");
    expect(screen.queryByText("The numbers below are from the last successful load.")).not.toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(consoleError).toHaveBeenCalled();
  });
});
