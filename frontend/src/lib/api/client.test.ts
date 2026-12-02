// Example test for SCRUM-148/SCRUM-225: shows the pattern for testing a
// module that calls fetch, by mocking fetch itself. request() is the one
// place every API call goes through, so it's worth covering well.

import { afterEach, describe, expect, it, vi } from "vitest";
import { request, requestFile } from "./client";
import { ApiError, ApiValidationError } from "./errors";

function mockFetchOnce(response: {
  ok: boolean;
  status: number;
  json?: () => Promise<unknown>;
}) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: response.ok,
    status: response.status,
    json: response.json ?? (() => Promise.resolve(undefined)),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("request base URL", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  // BASE_URL is read when the module loads, so each case sets the variable and imports it afresh.
  async function requestWithBaseUrl(value: string | undefined) {
    if (value === undefined) {
      vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", undefined as unknown as string);
      delete process.env.NEXT_PUBLIC_API_BASE_URL;
    } else {
      vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", value);
    }
    vi.resetModules();
    const fetchMock = mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });
    const { request: freshRequest } = await import("./client");
    await freshRequest("/api/auth/me");
    return fetchMock;
  }

  it("calls the local backend when the variable is not set", async () => {
    const fetchMock = await requestWithBaseUrl(undefined);

    expect(fetchMock.mock.calls[0][0]).toBe("http://localhost:8080/api/auth/me");
  });

  it("uses a relative URL when the variable is empty, so the app's own origin is called", async () => {
    const fetchMock = await requestWithBaseUrl("");

    expect(fetchMock.mock.calls[0][0]).toBe("/api/auth/me");
  });

  it("calls the given backend directly, ignoring a trailing slash", async () => {
    const fetchMock = await requestWithBaseUrl("https://api.example.com/");

    expect(fetchMock.mock.calls[0][0]).toBe("https://api.example.com/api/auth/me");
  });
});

describe("request", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("calls the backend's base URL with the given path", async () => {
    const fetchMock = mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });

    await request("/api/admin/school-settings/times");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://localhost:8080/api/admin/school-settings/times",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("always sends the session cookies", async () => {
    const fetchMock = mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });

    await request("/api/auth/me");

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("sends Content-Type and a JSON body only when there is a body", async () => {
    const fetchMock = mockFetchOnce({ ok: true, status: 204 });

    await request("/api/auth/login", { method: "POST", body: { email: "a@b.com" } });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@b.com" }),
      }),
    );
  });

  it.each(["PUT", "DELETE"] as const)("sends %s as the method", async (method) => {
    const fetchMock = mockFetchOnce({ ok: true, status: 204 });

    await request("/api/head-of-transport/routes/r-1", { method });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ method }),
    );
  });

  it("sends the JSON body with a PUT", async () => {
    const fetchMock = mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });

    await request("/api/head-of-transport/routes/r-1", { method: "PUT", body: { name: "Hamra" } });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Hamra" }),
      }),
    );
  });

  it("sends no body and no Content-Type for a plain GET", async () => {
    const fetchMock = mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });

    await request("/api/admin/school-calendar/holidays");

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ headers: undefined, body: undefined }),
    );
  });

  it("resolves with the parsed body on a 200", async () => {
    mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({ arrivalTime: "07:30" }) });

    await expect(request("/api/admin/school-settings/times")).resolves.toEqual({
      arrivalTime: "07:30",
    });
  });

  it("resolves with undefined on a 204, without reading a body", async () => {
    const jsonSpy = vi.fn().mockResolvedValue({ shouldNotBeRead: true });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 204, json: jsonSpy }),
    );

    await expect(request("/api/auth/logout", { method: "POST" })).resolves.toBeUndefined();
    expect(jsonSpy).not.toHaveBeenCalled();
  });

  it("throws ApiValidationError when the backend sends a field error map", async () => {
    mockFetchOnce({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ detail: "Validation failed", errors: { date: "Date is required" } }),
    });

    await expect(request("/api/admin/school-calendar/holidays", { method: "POST", body: {} }))
      .rejects.toThrow(ApiValidationError);
  });

  it("carries every field error through to the caller", async () => {
    mockFetchOnce({
      ok: false,
      status: 400,
      json: () => Promise.resolve({ errors: { date: "Date is required" } }),
    });

    try {
      await request("/api/admin/school-calendar/holidays", { method: "POST", body: {} });
      expect.unreachable("expected request() to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiValidationError);
      expect((error as ApiValidationError).errors).toEqual({ date: "Date is required" });
    }
  });

  it("throws ApiError with the status and detail when there is no error map", async () => {
    mockFetchOnce({ ok: false, status: 409, json: () => Promise.resolve({ detail: "Already exists" }) });

    try {
      await request("/api/admin/school-calendar/holidays", { method: "POST", body: {} });
      expect.unreachable("expected request() to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(409);
      expect((error as ApiError).message).toBe("Already exists");
      expect((error as ApiError).studentIds).toBeUndefined();
    }
  });

  it("keeps the optimize 409's studentIds next to the detail", async () => {
    mockFetchOnce({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ detail: "Lina Saad has no pin.", studentIds: ["s-1"] }),
    });

    try {
      await request("/api/head-of-transport/routes/r-1/optimization", { method: "POST" });
      expect.unreachable("expected request() to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).message).toBe("Lina Saad has no pin.");
      expect((error as ApiError).studentIds).toEqual(["s-1"]);
    }
  });

  it("drops a studentIds that isn't a list of strings", async () => {
    mockFetchOnce({ ok: false, status: 409, json: () => Promise.resolve({ detail: "x", studentIds: [1, 2] }) });

    await expect(request("/api/x", { method: "POST" })).rejects.toMatchObject({ studentIds: undefined });
  });

  it("throws ApiError with a fallback message when the error body is empty", async () => {
    // A 401 from /api/auth/me has no body, so .json() rejects rather than parsing.
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.reject(new SyntaxError("Unexpected end of JSON input")),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      await request("/api/auth/me");
      expect.unreachable("expected request() to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(401);
      expect((error as ApiError).message).toBe("Request failed");
    }
  });

  it("rejects as a plain network failure when fetch itself fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(request("/api/auth/me")).rejects.toThrow("Failed to fetch");
  });
});

describe("request timeoutMs", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("sends no signal when timeoutMs is not given", async () => {
    const fetchMock = mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });

    await request("/api/auth/me");

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal: undefined }),
    );
  });

  it("sends an AbortSignal when timeoutMs is given", async () => {
    const fetchMock = mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });

    await request("/api/auth/me", { timeoutMs: 5000 });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  // A real fetch rejects with a DOMException named "AbortError" once its signal
  // aborts; the mock here does the same so the test matches what callers see.
  function fetchThatRejectsOnAbort() {
    return vi.fn((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });
  }

  it("aborts and rejects once timeoutMs elapses with no answer", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchThatRejectsOnAbort());

    const pending = request("/api/auth/me", { timeoutMs: 3000 });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(3000);

    await assertion;
  });

  it("clears the timeout once the response arrives, so it never fires later", async () => {
    vi.useFakeTimers();
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({}) });

    await request("/api/auth/me", { timeoutMs: 3000 });

    expect(clearSpy).toHaveBeenCalled();
  });

  // The headers arrive at once but the body never does; like a real body read,
  // json() rejects with an AbortError once the request's signal aborts.
  function fetchWithStalledBody(status: number) {
    return vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve({
        ok: status >= 200 && status < 300,
        status,
        json: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("The operation was aborted.", "AbortError"));
            });
          }),
      }),
    );
  }

  it("aborts a 200 whose body stalls once timeoutMs elapses", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchWithStalledBody(200));

    const pending = request("/api/auth/me", { timeoutMs: 3000 });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(3000);

    await assertion;
  });

  it("rejects a 409 whose body stalls as an AbortError, not an ApiError", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchWithStalledBody(409));

    const pending = request("/api/auth/me", { timeoutMs: 3000 });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(3000);

    await assertion;
    await expect(pending).rejects.not.toBeInstanceOf(ApiError);
  });

  it("resolves a 200 read in time and leaves no timer behind", async () => {
    vi.useFakeTimers();
    mockFetchOnce({ ok: true, status: 200, json: () => Promise.resolve({ id: "u1" }) });

    await expect(request("/api/auth/me", { timeoutMs: 3000 })).resolves.toEqual({ id: "u1" });

    expect(vi.getTimerCount()).toBe(0);
  });

  it("throws ApiError or ApiValidationError for a 409 read in time, and clears the timer", async () => {
    vi.useFakeTimers();
    mockFetchOnce({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ errors: { name: "Name is taken" } }),
    });
    await expect(request("/api/routes", { method: "POST", timeoutMs: 3000 })).rejects.toBeInstanceOf(
      ApiValidationError,
    );
    expect(vi.getTimerCount()).toBe(0);

    mockFetchOnce({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ detail: "Run already started" }),
    });
    await expect(request("/api/runs/r1/start", { method: "POST", timeoutMs: 3000 })).rejects.toMatchObject({
      status: 409,
      message: "Run already started",
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timer on a 204 without reading a body", async () => {
    vi.useFakeTimers();
    const jsonSpy = vi.fn().mockResolvedValue({ shouldNotBeRead: true });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 204, json: jsonSpy }));

    await expect(request("/api/runs/r1/location", { method: "PUT", timeoutMs: 3000 })).resolves.toBeUndefined();

    expect(jsonSpy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("request Retry-After (SCRUM-288)", () => {
  afterEach(() => vi.unstubAllGlobals());

  async function failWith(retryAfter?: string) {
    const headers = new Headers();
    if (retryAfter !== undefined) headers.set("Retry-After", retryAfter);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "Slow down" }), { status: 429, headers })),
    );
    return request<void>("/api/auth/login", { method: "POST", body: {} }).then(
      () => undefined as never,
      (error: unknown) => error as ApiError,
    );
  }

  it("keeps a whole number of seconds on the ApiError", async () => {
    const error = await failWith("42");
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBe(42);
  });

  it.each([undefined, "", "soon", "-5", "1.5", "Wed, 21 Oct 2026 07:28:00 GMT"])(
    "drops a Retry-After of %j",
    async (value) => {
      expect((await failWith(value)).retryAfterSeconds).toBeUndefined();
    },
  );

  it("copes with an answer that has no headers at all", async () => {
    mockFetchOnce({ ok: false, status: 429, json: () => Promise.resolve({ detail: "Slow down" }) });
    const error = await request<void>("/x").then(
      () => undefined as never,
      (e: unknown) => e as ApiError,
    );
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBeUndefined();
  });
});

// Shared by both requestFile() describes below.
function mockCsvResponse(disposition?: string) {
  const headers = new Headers({ "Content-Type": "text/csv" });
  if (disposition !== undefined) headers.set("Content-Disposition", disposition);
  const fetcher = vi.fn().mockResolvedValue(new Response("date,runs\r\n2026-11-03,4\r\n", { status: 200, headers }));
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

// Why requestFile() exists at all, and not a plain fetch in the caller: request() always calls
// response.json() on a 2xx, which would throw on a CSV body; see the comment on requestFile() in client.ts.
describe("requestFile", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("calls the backend's base URL with credentials and no body", async () => {
    const fetcher = mockCsvResponse('attachment; filename="wassel-transport-2026-11-03_2026-11-05.csv"');

    await requestFile("/api/head-of-transport/transport-totals/export?from=2026-11-03&to=2026-11-05");

    expect(fetcher).toHaveBeenCalledWith(
      "http://localhost:8080/api/head-of-transport/transport-totals/export?from=2026-11-03&to=2026-11-05",
      { method: "GET", credentials: "include" },
    );
  });

  it("resolves with the body as a Blob and the file name from Content-Disposition", async () => {
    mockCsvResponse('attachment; filename="wassel-transport-2026-11-03_2026-11-05.csv"');

    const { blob, fileName } = await requestFile("/api/x");

    expect(blob).toBeInstanceOf(Blob);
    expect(await blob.text()).toBe("date,runs\r\n2026-11-03,4\r\n");
    expect(fileName).toBe("wassel-transport-2026-11-03_2026-11-05.csv");
  });

  it("reads the filename* form, percent-decoded", async () => {
    mockCsvResponse("attachment; filename*=UTF-8''wassel-transport-2026-11-03_2026-11-05.csv");

    const { fileName } = await requestFile("/api/x");

    expect(fileName).toBe("wassel-transport-2026-11-03_2026-11-05.csv");
  });

  it("resolves with an undefined file name when Content-Disposition is missing", async () => {
    mockCsvResponse();

    const { fileName } = await requestFile("/api/x");

    expect(fileName).toBeUndefined();
  });

  it.each([401, 403, 404, 429])("throws ApiError with the status for a %d answer", async (status) => {
    const headers = new Headers({ "Retry-After": "30" });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "No." }), { status, headers })),
    );

    try {
      await requestFile("/api/x");
      expect.unreachable("expected requestFile() to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(status);
      expect((error as ApiError).message).toBe("No.");
    }
  });

  it("keeps the Retry-After seconds on a 429, the same mapping as request()", async () => {
    const headers = new Headers({ "Retry-After": "30" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({}), { status: 429, headers })));

    const error = await requestFile("/api/x").then(
      () => undefined as never,
      (e: unknown) => e as ApiError,
    );
    expect(error.retryAfterSeconds).toBe(30);
  });

  it("throws ApiValidationError when the backend sends a field error map", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ errors: { to: "message" } }), { status: 400 })),
    );

    await expect(requestFile("/api/x")).rejects.toBeInstanceOf(ApiValidationError);
  });

  it("throws ApiError with a fallback message for an empty error body", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.reject(new SyntaxError("Unexpected end of JSON input")),
      headers: new Headers(),
    });
    vi.stubGlobal("fetch", fetcher);

    try {
      await requestFile("/api/x");
      expect.unreachable("expected requestFile() to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(401);
      expect((error as ApiError).message).toBe("Request failed");
    }
  });

  it("rejects as a plain network failure when fetch itself fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));

    await expect(requestFile("/api/x")).rejects.toThrow("Failed to fetch");
  });
});

// Same AbortController/timer pattern as request()'s own "request timeoutMs" describe above, reused by
// requestFile() for the one caller that needs it today (transportTotals.ts, a CSV that can take longer
// than a plain JSON read).
describe("requestFile timeoutMs", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function fetchThatRejectsOnAbort() {
    return vi.fn((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    });
  }

  it("sends no signal when timeoutMs is not given", async () => {
    const fetcher = mockCsvResponse();

    await requestFile("/api/x");

    expect(fetcher).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ signal: undefined }));
  });

  it("a stalled fetch rejects with AbortError after the timeout", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchThatRejectsOnAbort());

    const pending = requestFile("/api/x", { timeoutMs: 30_000 });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(30_000);

    await assertion;
  });

  // The headers arrive at once but a non-2xx's error body never does; errorFor's aborted() hook (shared
  // with request()) must turn that stalled json() rejection into the same AbortError, not an ApiError.
  function fetchWithStalledErrorBody(status: number) {
    return vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve({
        ok: false,
        status,
        json: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("The operation was aborted.", "AbortError"));
            });
          }),
        headers: new Headers(),
      }),
    );
  }

  it("a stalled error body on a non-2xx also rejects as AbortError", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", fetchWithStalledErrorBody(503));

    const pending = requestFile("/api/x", { timeoutMs: 30_000 });
    const assertion = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(30_000);

    await assertion;
    await expect(pending).rejects.not.toBeInstanceOf(ApiError);
  });

  it("without timeoutMs, a stalled error body rejects as the plain ApiError it always was, never AbortError", async () => {
    const fetcher = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: () => Promise.reject(new SyntaxError("Unexpected end of JSON input")),
      headers: new Headers(),
    });
    vi.stubGlobal("fetch", fetcher);

    await expect(requestFile("/api/x")).rejects.toBeInstanceOf(ApiError);
  });

  it("resolves a 200 read in time and leaves no timer behind", async () => {
    vi.useFakeTimers();
    mockCsvResponse('attachment; filename="x.csv"');

    await expect(requestFile("/api/x", { timeoutMs: 30_000 })).resolves.toMatchObject({ fileName: "x.csv" });

    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timer on a non-2xx read in time", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: "No." }), { status: 403 })),
    );

    await expect(requestFile("/api/x", { timeoutMs: 30_000 })).rejects.toBeInstanceOf(ApiError);
    expect(vi.getTimerCount()).toBe(0);
  });
});
