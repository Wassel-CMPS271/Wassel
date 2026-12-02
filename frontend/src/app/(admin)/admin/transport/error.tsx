"use client";

import { ScreenError } from "@/components/admin/ScreenError";

export default function TransportError({ reset }: { reset: () => void }) {
  return <ScreenError message="Something went wrong showing the transport overview." reset={reset} />;
}
