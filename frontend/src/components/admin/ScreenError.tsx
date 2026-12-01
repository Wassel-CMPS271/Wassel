"use client";

import { Button } from "@/components/ui/Button";
import { colors, spacing, sizing } from "@/styles/tokens";

// What an admin screen shows if it throws while rendering (its route's error.tsx): the rest of the admin area (its
// navigation) stays up, and Try again renders the screen afresh.
export function ScreenError({ message, reset }: { message: string; reset: () => void }) {
  return (
    <main className="mx-auto flex flex-col items-start" style={{ padding: spacing.xl, gap: spacing.sm }}>
      <p role="alert" style={{ color: colors.error[500] }}>
        {message}
      </p>
      <Button variant="secondary" style={{ minHeight: sizing.tapTarget }} onClick={reset}>
        Try again
      </Button>
    </main>
  );
}
