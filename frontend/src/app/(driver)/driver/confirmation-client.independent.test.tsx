import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { DriverDay, Run } from "@/lib/api/runs";
import { day, instant, run, student } from "@/test-support/driverContract";
import DriverTodayPage from "./page";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
// Only layout-owned authentication context is supplied. All run/replay clients,
// request(), ApiError mapping, queue and stop UI are the actual working modules.
vi.mock("@/components/auth/RoleGuard", async () => ({
  ...await vi.importActual("@/components/auth/RoleGuard"),
  useCurrentUser: () => ({ id: "user-250", email: "independent@e2e.invalid", role: "DRIVER", schoolId: "school-250" }),
}));

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const initial = run({ stops: [student(1), student(2)] });
const pathOf = (input: RequestInfo | URL) => new URL(String(input), "http://localhost").pathname;
const confirmationPath = `/api/driver/runs/${initial.id}/students/${student(1).studentId}/confirmation`;
let serverDay: DriverDay;
let replies: (() => Response)[];
let unexpected: string[];
let fetcher: ReturnType<typeof vi.fn>;
const calls = (method: string) => fetcher.mock.calls.filter(([, init]) => init?.method === method);
const row = (position = 1) => screen.getByText(`Student${position} Independent`).closest("li")!;
function save(value: Run) { serverDay = day([value]); return Response.json(value); }
function assertWire(index: number, status: string) {
  const [input, init] = calls("PUT")[index];
  expect(pathOf(input)).toBe(confirmationPath);
  expect(init).toMatchObject({ method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" } });
  const body = JSON.parse(init.body) as { status: string; clientRequestId: string };
  expect(body.clientRequestId).toMatch(uuid);
  expect(body).toEqual({ status, clientRequestId: body.clientRequestId });
  return body;
}
function otherStudentRemainsActionable() {
  expect(within(row(2)).queryByRole("alert")).not.toBeInTheDocument();
  expect(within(row(2)).queryByText(/^Couldn't send/)).not.toBeInTheDocument();
  expect(within(row(2)).queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  expect(within(row(2)).getByRole("button", { name: "Picked up" })).toBeEnabled();
}
beforeEach(() => {
  router.replace.mockReset(); localStorage.clear(); vi.setSystemTime(new Date(instant));
  serverDay = day([initial]); replies = []; unexpected = [];
  fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = pathOf(input);
    if (path === "/api/driver/runs/today" && init?.method === "GET") return Response.json(serverDay);
    if (path === `/api/driver/runs/${initial.id}/start` && init?.method === "POST") {
      return save({ ...serverDay.runs[0], state: "IN_PROGRESS", startedAt: instant });
    }
    if (path === confirmationPath && init?.method === "PUT" && replies.length) return replies.shift()!();
    unexpected.push(`${init?.method} ${path}`);
    throw new Error("Unexpected independent-test HTTP request");
  });
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => {
  cleanup(); localStorage.clear(); vi.unstubAllGlobals(); vi.useRealTimers();
  expect(unexpected).toEqual([]);
});
async function show() {
  render(<DriverTodayPage />);
  await screen.findByRole("heading", { name: initial.route.name });
  await waitFor(() => expect(row()).toBeVisible());
  expect(calls("GET")).toHaveLength(1);
  expect(calls("GET")[0][1]).toMatchObject({ credentials: "include", body: undefined });
}

it("drops a run-state 409, refetches NOT_STARTED and requires Start before a fresh same-action tap", async () => {
  const detail = "Run is NOT_STARTED, so it cannot be confirmed";
  replies.push(() => {
    serverDay = day([run({ state: "NOT_STARTED", stops: initial.stops })]);
    return Response.json({ detail }, { status: 409 });
  }, () => save(run({ stops: [student(1, { confirmation: { status: "NOT_PRESENT", at: instant } }), student(2)] })));
  await show();
  fireEvent.click(within(row()).getByRole("button", { name: "Not present" }));
  expect(await within(row()).findByRole("alert")).toHaveTextContent(detail);
  await waitFor(() => expect(screen.getByRole("button", { name: "Start run" })).toBeEnabled());
  expect(calls("GET")).toHaveLength(2); expect(calls("PUT")).toHaveLength(1);
  expect(within(row()).queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  expect(within(row()).queryByRole("button", { name: "Not present" })).not.toBeInTheDocument();
  expect(within(row(2)).queryByRole("alert")).not.toBeInTheDocument();
  expect(within(row(2)).queryByRole("button", { name: "Picked up" })).not.toBeInTheDocument();
  const first = assertWire(0, "NOT_PRESENT");
  fireEvent.click(screen.getByRole("button", { name: "Start run" }));
  await screen.findByRole("button", { name: "End run" }); otherStudentRemainsActionable();
  expect(calls("POST")).toHaveLength(1);
  expect(calls("POST")[0][1]).toMatchObject({ credentials: "include", body: undefined });
  fireEvent.click(within(row()).getByRole("button", { name: "Not present" }));
  await within(row()).findByText(/^Sent.*Not present/i);
  expect(calls("PUT")).toHaveLength(2);
  const next = assertWire(1, "NOT_PRESENT"); expect(next.clientRequestId).not.toBe(first.clientRequestId);
  expect(within(row()).getByText(/done.*not present/i)).toBeVisible();
  expect(within(row()).queryByRole("alert")).not.toBeInTheDocument(); otherStudentRemainsActionable();
});

it("refetches the other device's PICKED_UP after a table 409 and only offers the legal next action", async () => {
  const picked = run({ stops: [student(1, { confirmation: { status: "PICKED_UP", at: instant } }), student(2)] });
  const detail = "Student is PICKED_UP, so they cannot be marked NOT_PRESENT";
  replies.push(() => { serverDay = day([picked]); return Response.json({ detail }, { status: 409 }); },
    () => save(run({ stops: [student(1, { confirmation: { status: "DROPPED_OFF", at: instant } }), student(2)] })));
  await show(); fireEvent.click(within(row()).getByRole("button", { name: "Not present" }));
  expect(await within(row()).findByRole("alert")).toHaveTextContent(detail);
  await waitFor(() => expect(within(row()).getByRole("button", { name: "Dropped off" })).toBeEnabled());
  expect(calls("GET")).toHaveLength(2); expect(calls("PUT")).toHaveLength(1);
  expect(within(row()).queryByRole("button", { name: "Not present" })).not.toBeInTheDocument();
  expect(within(row()).queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  otherStudentRemainsActionable(); const first = assertWire(0, "NOT_PRESENT");
  fireEvent.click(within(row()).getByRole("button", { name: "Dropped off" }));
  await within(row()).findByText(/^Sent.*Dropped off/i);
  expect(calls("PUT")).toHaveLength(2);
  expect(assertWire(1, "DROPPED_OFF").clientRequestId).not.toBe(first.clientRequestId);
  expect(within(row()).getByText(/done.*dropped off/i)).toBeVisible(); otherStudentRemainsActionable();
});

it.each([500, 429, 408])("keeps an HTTP %s confirmation scoped and retries the same status and key", async status => {
  const detail = "Confirmation service temporarily unavailable [private diagnostic]";
  replies.push(() => Response.json({ detail }, { status }),
    () => save(run({ stops: [student(1, { confirmation: { status: "NOT_PRESENT", at: instant } }), student(2)] })));
  await show(); fireEvent.click(within(row()).getByRole("button", { name: "Not present" }));
  const statusMessage = await within(row()).findByText(/^Couldn't send/);
  expect(statusMessage).toBeVisible();
  expect(statusMessage.closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
  expect(document.body).not.toHaveTextContent(detail);
  const retry = within(row()).getByRole("button", { name: "Try again" });
  await waitFor(() => expect(retry).toBeEnabled());
  otherStudentRemainsActionable(); expect(calls("PUT")).toHaveLength(1);
  const first = assertWire(0, "NOT_PRESENT");
  fireEvent.click(retry);
  await within(row()).findByText(/^Sent.*Not present/i);
  expect(calls("PUT")).toHaveLength(2); expect(assertWire(1, "NOT_PRESENT")).toEqual(first);
  expect(within(row()).getByText(/done.*not present/i)).toBeVisible();
  expect(within(row()).queryByRole("alert")).not.toBeInTheDocument();
  expect(within(row()).queryByText(/^Couldn't send/)).not.toBeInTheDocument();
  expect(within(row()).queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  expect(document.body).not.toHaveTextContent(detail); otherStudentRemainsActionable();
  expect(calls("GET")).toHaveLength(1);
});
