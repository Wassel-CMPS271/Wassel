"use client";

import { Button } from "@/components/ui/Button";
import { colors, sizing, spacing } from "@/styles/tokens";

// What the admin sees if the attendance screen throws while rendering (same pattern as transport/error.tsx):
// the rest of the admin area (its navigation) stays up, and Try again renders the screen afresh.
export default function AttendanceError({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto flex flex-col items-start" style={{ padding: spacing.xl, gap: spacing.sm }}>
      <p role="alert" style={{ color: colors.error[500] }}>
        Something went wrong showing attendance.
      </p>
      <Button variant="secondary" style={{ minHeight: sizing.tapTarget }} onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
