// How the platform health screen writes its numbers (SCRUM-306).

const MINUTE = 60_000;
const NOT_ENOUGH = "less than a minute";

// Under a minute, negative (this device's clock is behind the backend's) or not a number: nothing to divide by.
const isUsable = (elapsedMs: number) => Number.isFinite(elapsedMs) && elapsedMs >= MINUTE;

export function formatUptime(elapsedMs: number): string {
  if (!isUsable(elapsedMs)) return NOT_ENOUGH;
  const minutes = Math.floor(elapsedMs / MINUTE);
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  if (hours < 24) return `${hours} h ${minutes % 60} min`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

export const formatCount = (n: number) => n.toLocaleString("en-US");

/** The average requests a minute since the backend started, or null while that is less than a minute. */
export function perMinute(total: number, elapsedMs: number): string | null {
  return isUsable(elapsedMs)
    ? (total / (elapsedMs / MINUTE)).toLocaleString("en-US", { maximumFractionDigits: 1 })
    : null;
}

// A share of requests as a percent with at most two decimals. Availability is rounded down and an error rate up, so
// neither hides an error: "100%" and "0%" appear only when the rate is under 5e-9 (no error in practice; a real one
// would take over 100 million requests to fall below it). The rate is rounded to 8 decimals first so floating-point
// noise (0.996 * 10000 is not exactly 9960) cannot tip the rounding.
export function formatShare(rate: number | null, rounding: "floor" | "ceil"): string | null {
  if (rate === null) return null;
  const hundredths = Math[rounding](Math.round(rate * 1e8) / 1e4);
  return `${hundredths / 100}%`;
}

export const availabilityOf = (errorRate: number | null) => (errorRate === null ? null : 1 - errorRate);

/** The moment the backend started, in the viewer's zone (or `timeZone`), with the zone's name. */
export function formatSince(iso: string, timeZone?: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short", timeZone,
  });
}
