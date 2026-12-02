import { ApiError } from "@/lib/api/errors";

// Why an admin screen's load failed, in the words the admin gets. Only the status decides, never the server's own
// text. Shared by the read-only admin screens (Transport, Platform health) so their failure rules stay the same.
export type Failure = "signedOut" | "denied" | "busy" | "other";

export function failureOf(error: unknown): Failure {
  if (error instanceof ApiError) {
    if (error.status === 401) return "signedOut";
    if (error.status === 403) return "denied";
    if (error.status === 429) return "busy";
  }
  return "other";
}

/** The alert text for each failure; `subject` completes "access to ..." and "load ..." (e.g. "the transport overview"). */
export const failureTexts = (subject: string): Record<Failure, string> => ({
  signedOut: "Your session has ended. Please sign in again.",
  denied: `You don't have access to ${subject}.`,
  busy: "Too many requests. Wait a moment, then try again.",
  other: `Couldn't load ${subject}. Please try again.`,
});
