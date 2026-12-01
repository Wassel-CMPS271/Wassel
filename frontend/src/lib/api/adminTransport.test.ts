// Tests for the admin transport overview module (SCRUM-276), from
// docs/contracts/admin-transport-overview.md. fetch is stubbed at the network boundary, as in
// headOfTransport.test.ts, and the success body is the contract's own sample.

import { afterEach, describe, expect, it, vi } from "vitest";
import sample from "../../../../docs/contracts/samples/admin-transport-overview/overview.json";
import futureDate from "../../../../docs/contracts/samples/admin-transport-overview/overview-future-date.json";
import { getTransportOverview, type TransportOverview } from "./adminTransport";
import { ApiError, ApiValidationError } from "./errors";

const URL = "http://localhost:8080/api/admin/transport-overview";

function mockFetchOnce(ok: boolean, status: number, body?: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({ ok, status, json: () => Promise.resolve(body) });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getTransportOverview", () => {
  it("asks for today with no query and sends the session cookie", async () => {
    const fetchMock = mockFetchOnce(true, 200, sample);

    const overview: TransportOverview = await getTransportOverview();

    expect(overview.runs).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledWith(URL, expect.objectContaining({ credentials: "include" }));
  });

  it("puts the day in the query", async () => {
    const fetchMock = mockFetchOnce(true, 200, sample);

    await getTransportOverview("2026-11-02");

    expect(fetchMock.mock.calls[0][0]).toBe(`${URL}?date=2026-11-02`);
  });

  it("surfaces a future date as an ApiValidationError on date", async () => {
    mockFetchOnce(false, 400, futureDate);

    await expect(getTransportOverview("2030-01-01")).rejects.toEqual(
      expect.objectContaining({ errors: { date: "The date must not be after today" } }),
    );
    mockFetchOnce(false, 400, futureDate);
    await expect(getTransportOverview("2030-01-01")).rejects.toBeInstanceOf(ApiValidationError);
  });

  it("surfaces any other failure as an ApiError", async () => {
    mockFetchOnce(false, 500, { detail: "Internal error" });

    await expect(getTransportOverview()).rejects.toBeInstanceOf(ApiError);
  });
});

describe("an answer that is not an overview", () => {
  it.each([
    ["null", null],
    ["a list", []],
    ["no runs", { ...sample, runs: undefined }],
    ["runs that are not a list", { ...sample, runs: "none" }],
    ["no figures", { ...sample, figures: undefined }],
    ["a row with no counts", { ...sample, runs: [{ ...sample.runs[0], counts: null }] }],
    ["a row with no driver", { ...sample, runs: [{ ...sample.runs[0], driver: undefined }] }],
  ])("is an error, not a value to render: %s", async (_name, body) => {
    mockFetchOnce(true, 200, body);

    await expect(getTransportOverview()).rejects.toThrow("unexpected shape");
  });

  it("lets a state it does not know through, for the screen to show as it is", async () => {
    mockFetchOnce(true, 200, { ...sample, runs: [{ ...sample.runs[0], state: "PAUSED" }] });

    await expect(getTransportOverview()).resolves.toMatchObject({ runs: [{ state: "PAUSED" }] });
  });
});
