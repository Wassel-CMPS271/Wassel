// The one place the frontend calls the backend. Every call carries the session
// cookies (credentials: "include"), so the frontend and the API must be served
// from the same site: the cookies are SameSite=Strict.
//
// NEXT_PUBLIC_API_BASE_URL decides where calls go:
//   - not set: http://localhost:8080, the backend of local development (next dev).
//   - a URL: that backend directly (the backend's CORS must allow this site's origin).
//   - empty: relative URLs (/api/...), which the app proxies to the backend (see
//     next.config.ts), so the browser only talks to its own origin. This is how a deployment runs.

import { ApiError, ApiValidationError } from "./errors";

// `=== undefined` and not `||`: an empty value is meaningful (relative URLs), not "unset".
const configuredBaseUrl = process.env.NEXT_PUBLIC_API_BASE_URL;
const BASE_URL =
  configuredBaseUrl === undefined ? "http://localhost:8080" : configuredBaseUrl.replace(/\/+$/, "");

interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  // Aborts the call after this many ms with no answer. Unset by default (no
  // timeout), so existing callers are unaffected. A caller that needs to find
  // out an attempt is stuck rather than wait on it forever (the offline queue,
  // SCRUM-273) passes this; the abort rejects like any other network failure
  // (a DOMException named "AbortError"), so it's already "try again" to code
  // that only distinguishes ApiValidationError and ApiError from everything else.
  timeoutMs?: number;
}

// Resolves with the parsed JSON body, or undefined for a 204. A failure throws
// ApiValidationError when the backend sent an `errors` map, else ApiError. A
// network failure rejects as it is, so callers treat anything else as "try again".
export async function request<T = void>(
  path: string,
  { method = "GET", body, timeoutMs }: RequestOptions = {},
): Promise<T> {
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  const timer = controller && setTimeout(() => controller.abort(), timeoutMs);
  // The timer runs until the body is read, not just until the headers arrive:
  // a body that stalls would otherwise hang the call forever.
  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: "include",
      // The backend's CORS only allows Content-Type, so send it only with a body.
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller?.signal,
    });

    if (response.ok) {
      return (response.status === 204 ? undefined : await response.json()) as T;
    }

    throw await errorFor(response, () => controller?.signal.aborted ?? false);
  } finally {
    clearTimeout(timer);
  }
}

// Turns a non-2xx response into the ApiValidationError or ApiError callers expect; shared by request() and
// requestFile() below, so a CSV call fails the same way a JSON call does. `aborted()` reports whether a
// timeout fired, so a stalled body read on a failure status still rejects as the AbortError it is, not a
// misleading ApiError (request() is the only caller that ever passes a controller that can report true).
async function errorFor(response: Response, aborted: () => boolean): Promise<ApiValidationError | ApiError> {
  // The body can be empty or not JSON (a 401 from /api/auth/me is empty).
  const problem = await response.json().catch((error: unknown) => {
    if (aborted()) throw error;
    return undefined;
  });
  if (problem?.errors && typeof problem.errors === "object") {
    return new ApiValidationError(problem.errors);
  }
  return new ApiError(response.status, problem?.detail, studentIdsOf(problem), retryAfterOf(response));
}

// request() always reads a 2xx body as JSON, so a non-JSON success body (a CSV export) would throw a
// SyntaxError that looks exactly like a network failure. requestFile() is the one exception to "every call
// goes through request()": same base URL, cookies and GET, but it reads the body as a Blob and reports the
// file name the server gave it, for the one kind of call whose success body isn't JSON (today, only the
// transport totals export, lib/api/transportTotals.ts). `timeoutMs` is the same optional abort-after-this-
// long pattern as request(), including the aborted() hook into errorFor so a stalled failure body still
// rejects as the AbortError it is, not a misleading ApiError.
export async function requestFile(
  path: string,
  { timeoutMs }: { timeoutMs?: number } = {},
): Promise<{ blob: Blob; fileName: string | undefined }> {
  const controller = timeoutMs === undefined ? undefined : new AbortController();
  const timer = controller && setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${BASE_URL}${path}`, {
      method: "GET",
      credentials: "include",
      signal: controller?.signal,
    });
    if (!response.ok) {
      throw await errorFor(response, () => controller?.signal.aborted ?? false);
    }
    return { blob: await response.blob(), fileName: fileNameOf(response) };
  } finally {
    clearTimeout(timer);
  }
}

// The file name from Content-Disposition ("attachment; filename=\"x.csv\"", or the filename* form). The
// backend's CORS exposes Retry-After and X-Request-Id, but not Content-Disposition (SecurityConfig.java),
// so this reads as undefined in local development, where the frontend and backend are different origins;
// it reads the real header once both are served through the same /api proxy, as a deployment is. Callers
// fall back to a name of their own.
function fileNameOf(response: Response): string | undefined {
  const header = response.headers?.get?.("Content-Disposition");
  if (!header) return undefined;
  const encoded = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(header);
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim().replace(/^"|"$/g, ""));
    } catch {
      // Falls through to the plain form below.
    }
  }
  const plain = /filename="?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : undefined;
}

// Retry-After in whole seconds. A date, a negative or a non-number is dropped,
// and so is an answer without headers.
function retryAfterOf(response: Response): number | undefined {
  const value = response.headers?.get?.("Retry-After");
  return value && /^\d+$/.test(value.trim()) ? Number(value) : undefined;
}

// Only a list of strings counts; anything else is dropped.
function studentIdsOf(problem: { studentIds?: unknown } | undefined): string[] | undefined {
  const ids = problem?.studentIds;
  return Array.isArray(ids) && ids.every((id) => typeof id === "string") ? ids : undefined;
}
