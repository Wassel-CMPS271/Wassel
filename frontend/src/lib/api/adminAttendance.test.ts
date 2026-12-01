// SCRUM-277: the admin's attendance and audit reads. These are the head of transportation's own
// docs/contracts/attendance.md endpoints (Hashem is widening them, SCRUM-277 background, to also allow
// ADMIN with the same URLs, filters and limits), so this module calls them directly, exactly as
// lib/api/adminTransport.ts already calls the admin's own transport-overview endpoint. Until that backend
// PR merges, an admin gets a 403 from the real API; every test here stubs fetch instead of hitting it.

import { afterEach, describe, expect, it, vi } from "vitest";
import attendancePage from "../../../../docs/contracts/samples/attendance/hot-attendance.json";
import deletedRoutePage from "../../../../docs/contracts/samples/attendance/hot-attendance-deleted-route.json";
import auditPage from "../../../../docs/contracts/samples/attendance/hot-attendance-audit.json";
import invalidRange from "../../../../docs/contracts/samples/attendance/invalid-range.json";
import { adminAttendanceRangeErrors, getAttendancePage, getAuditPage } from "./adminAttendance";
import { ApiError, ApiValidationError } from "./errors";

afterEach(() => vi.unstubAllGlobals());

function reply(body: unknown, status = 200) {
  const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

describe("getAttendancePage", () => {
  const from = "2026-11-04", to = "2026-11-04";

  it("calls the head of transportation's own attendance URL with the required range", async () => {
    const fetcher = reply(attendancePage);

    const page = await getAttendancePage({ from, to });

    expect(page.total).toBe(3);
    expect(page.items).toHaveLength(3);
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining(`/api/head-of-transport/attendance?from=${from}&to=${to}`),
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("sends the optional studentId, routeId, page and size, each once", async () => {
    const fetcher = reply(attendancePage);

    await getAttendancePage({ from, to, studentId: "s-1", routeId: "r-1", page: 2, size: 25 });

    const url = fetcher.mock.calls[0][0] as string;
    expect(url).toContain("studentId=s-1");
    expect(url).toContain("routeId=r-1");
    expect(url).toContain("page=2");
    expect(url).toContain("size=25");
  });

  it("omits studentId, routeId, page and size when not given", async () => {
    const fetcher = reply(attendancePage);

    await getAttendancePage({ from, to });

    const url = fetcher.mock.calls[0][0] as string;
    expect(url).not.toContain("studentId");
    expect(url).not.toContain("routeId");
    expect(url).not.toContain("page=");
    expect(url).not.toContain("size=");
  });

  it("accepts a deleted route's null name", async () => {
    reply(deletedRoutePage);

    const page = await getAttendancePage({ from, to });

    expect(page.items[0].route.name).toBeNull();
    expect(page.items[0].route.id).toBe("10000000-0000-4000-8000-000000000009");
  });

  it("accepts an empty page (nothing recorded in a valid range)", async () => {
    reply({ from, to, page: 0, size: 50, total: 0, items: [] });

    const page = await getAttendancePage({ from, to });

    expect(page.total).toBe(0);
    expect(page.items).toEqual([]);
  });

  it.each([
    { from: "2026-11-05", to: "2026-11-04" },
    { from: "2026-02-30", to: "2026-03-01" },
    { from: "", to: "2026-11-01" },
  ])("rejects an invalid range %j without a network request", async (range) => {
    const fetcher = reply(attendancePage);

    await expect(getAttendancePage(range)).rejects.toThrow("Invalid attendance date range");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("passes through the server's own 400 as ApiValidationError for a range the client itself accepted", async () => {
    // A range this short never fails attendanceRangeErrors, so this is purely request()'s own mapping of
    // the contract's ProblemDetail shape (invalid-range.json) to an ApiValidationError.
    reply(invalidRange, 400);

    await expect(getAttendancePage({ from, to })).rejects.toBeInstanceOf(ApiValidationError);
  });

  it("rejects 404 for an unknown or other-school route id, never an empty page", async () => {
    reply({ detail: "Route not found." }, 404);

    await expect(getAttendancePage({ from, to, routeId: "unknown" })).rejects.toMatchObject({ status: 404 });
  });

  it("rejects a malformed row instead of returning it", async () => {
    reply({ ...attendancePage, items: [{ ...attendancePage.items[0], direction: "UNKNOWN" }] });

    await expect(getAttendancePage({ from, to })).rejects.toThrow("Invalid attendance row");
  });

  it("rejects a body that is not a page", async () => {
    reply(null);

    await expect(getAttendancePage({ from, to })).rejects.toThrow("Invalid attendance page");
  });

  // Negative control: a 403 (the admin's real status today, until Hashem's PR merges) must reject even
  // though the stub's body is a perfectly valid page of rows. This proves the function reads the status,
  // not just whether there is a parseable body.
  it("rejects a refused role and returns no rows, even though the body is a valid page", async () => {
    reply(attendancePage, 403);

    const pending = getAttendancePage({ from, to });

    await expect(pending).rejects.toBeInstanceOf(ApiError);
    await expect(pending).rejects.toMatchObject({ status: 403 });
  });

  it("rejects 401 and 429 the same way request() always does", async () => {
    reply({}, 401);
    await expect(getAttendancePage({ from, to })).rejects.toMatchObject({ status: 401 });

    reply({ detail: "Slow down" }, 429);
    await expect(getAttendancePage({ from, to })).rejects.toMatchObject({ status: 429 });
  });
});

describe("getAuditPage", () => {
  const from = "2026-11-04", to = "2026-11-04";

  it("calls the audit URL and keeps a correction as two separate entries", async () => {
    const fetcher = reply(auditPage);

    const page = await getAuditPage({ from, to });

    expect(page.total).toBe(7);
    expect(page.items.map((entry) => entry.status)).toEqual(["DROPPED_OFF", "PICKED_UP", "DROPPED_OFF"]);
    expect(fetcher).toHaveBeenCalledWith(
      expect.stringContaining(`/api/head-of-transport/attendance/audit?from=${from}&to=${to}`),
      expect.objectContaining({ method: "GET", credentials: "include" }),
    );
  });

  it("rejects an invalid range without a network request", async () => {
    const fetcher = reply(auditPage);

    await expect(getAuditPage({ from: "2026-11-05", to: "2026-11-04" })).rejects.toThrow(
      "Invalid attendance date range",
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a malformed audit entry", async () => {
    reply({ ...auditPage, items: [{ ...auditPage.items[0], at: "not-a-moment" }] });

    await expect(getAuditPage({ from, to })).rejects.toThrow("Invalid audit entry");
  });

  // Negative control for the audit endpoint too.
  it("rejects a refused role and returns no entries, even though the body is a valid page", async () => {
    reply(auditPage, 403);

    await expect(getAuditPage({ from, to })).rejects.toMatchObject({ status: 403 });
  });
});

describe("adminAttendanceRangeErrors", () => {
  it("is exactly attendanceRangeErrors when no today is given", () => {
    expect(adminAttendanceRangeErrors({ from: "2026-01-01", to: "2026-03-03" })).toEqual({});
    expect(adminAttendanceRangeErrors({ from: "2026-03-04", to: "2026-01-01" }).to).toBeDefined();
  });

  it("adds the no-future-dates rule on top, keyed to the caller's today", () => {
    expect(adminAttendanceRangeErrors({ from: "2026-05-30", to: "2026-06-01" }, "2026-06-01")).toEqual({});
    expect(adminAttendanceRangeErrors({ from: "2026-06-02", to: "2026-06-02" }, "2026-06-01").from).toBeDefined();
    expect(adminAttendanceRangeErrors({ from: "2026-06-01", to: "2026-06-02" }, "2026-06-01").to).toBeDefined();
  });

  it("does not report the future-dates rule on a field that is already invalid for another reason", () => {
    // to before from, but neither date is after today: only the base ordering error should appear.
    const errors = adminAttendanceRangeErrors({ from: "2026-05-01", to: "2026-04-01" }, "2026-06-01");
    expect(errors.to).toBeDefined();
    expect(errors.from).toBeUndefined();
  });
});
