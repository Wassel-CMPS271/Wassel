"use client";

import { ScreenError } from "@/components/admin/ScreenError";

export default function HealthError({ reset }: { reset: () => void }) {
  return <ScreenError message="Something went wrong showing platform health." reset={reset} />;
}
