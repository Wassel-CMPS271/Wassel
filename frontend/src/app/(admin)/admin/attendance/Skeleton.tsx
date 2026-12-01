"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Card } from "@/components/ui/Card";
import { darkTheme, radius, spacing } from "@/styles/tokens";

// Decorative (aria-hidden): the accessible loading state is the status text next to it, as in
// transport/TransportOverviewSkeleton.tsx.
export function Skeleton() {
  const prefersReducedMotion = useReducedMotion();
  const block = (height: string) => (
    <motion.div
      style={{ width: "100%", height, borderRadius: radius.sm, backgroundColor: darkTheme.surface.skeleton }}
      animate={prefersReducedMotion ? { opacity: 0.7 } : { opacity: [0.45, 0.9, 0.45] }}
      transition={prefersReducedMotion ? { duration: 0.2 } : { duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
    />
  );
  return (
    <Card aria-hidden="true">
      <div className="flex flex-col" style={{ gap: spacing.md }}>
        {block("48px")}
        {block("48px")}
        {block("96px")}
      </div>
    </Card>
  );
}
