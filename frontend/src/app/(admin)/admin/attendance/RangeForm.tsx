"use client";

import type { ChangeEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { colors, darkTheme, radius, sizing, spacing, typography } from "@/styles/tokens";

export interface RouteOption {
  id: string;
  name: string;
}
export type RoutesStatus = "loading" | "ready" | "error";

interface RangeFormProps {
  from: string;
  to: string;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  fieldErrors: Record<string, string | undefined>;
  onApply: () => void;
  disabled: boolean;
  minDate: string;
  maxDate?: string;
  routeId: string;
  onRouteChange: (value: string) => void;
  routes: RouteOption[];
  routesStatus: RoutesStatus;
}

const minTarget = { minHeight: sizing.tapTarget };

// The shared date range (both dates required, at most 62 days, not in the future — validated on Apply by
// the caller) and the route filter: the only filter an admin can realistically use, since the student and
// route list endpoints are head-of-transport-only and the admin only ever sees route ids/names through
// GET /api/admin/transport-overview (adminTransport.ts). The route select applies immediately; the dates
// need an explicit Apply so a half-typed date never fires a request.
export function RangeForm({
  from, to, onFromChange, onToChange, fieldErrors, onApply, disabled,
  minDate, maxDate, routeId, onRouteChange, routes, routesStatus,
}: RangeFormProps) {
  // A holiday or a day with no runs (admin-transport-overview.md) answers with an empty route list, not a
  // failure: the select still has nothing useful to offer, so it is disabled the same way a failed load
  // disables it, but with its own, non-alert hint.
  const noRoutes = routesStatus === "ready" && routes.length === 0;

  let routeHint = null;
  if (routesStatus === "loading") {
    routeHint = (
      <span role="status" className="text-sm" style={{ color: darkTheme.text.muted }}>
        Loading routes…
      </span>
    );
  } else if (routesStatus === "error") {
    routeHint = (
      <span role="alert" className="text-sm" style={{ color: colors.error[500] }}>
        Couldn&apos;t load routes. The route filter is unavailable.
      </span>
    );
  } else if (noRoutes) {
    routeHint = (
      <span className="text-sm" style={{ color: darkTheme.text.muted }}>
        No routes run today, so the route filter is unavailable.
      </span>
    );
  }

  return (
    <Card>
      <form
        method="post"
        noValidate
        className="flex flex-col"
        style={{ gap: spacing.md }}
        onSubmit={(event) => {
          event.preventDefault();
          onApply();
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: spacing.md }}>
          <Input
            label="From date" type="date" value={from} min={minDate} max={maxDate}
            disabled={disabled} error={fieldErrors.from} style={minTarget}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onFromChange(event.target.value)}
          />
          <Input
            label="To date" type="date" value={to} min={minDate} max={maxDate}
            disabled={disabled} error={fieldErrors.to} style={minTarget}
            onChange={(event: ChangeEvent<HTMLInputElement>) => onToChange(event.target.value)}
          />
        </div>
        <p className="text-sm" style={{ color: darkTheme.text.secondary }}>
          Both dates are inclusive, at most 62 days apart, and not in the future.
        </p>

        <div className="flex flex-col min-w-0 max-w-full" style={{ gap: spacing.xs, maxWidth: "320px" }}>
          <label
            htmlFor="attendance-route-filter"
            className="text-sm font-medium"
            style={{ color: darkTheme.text.secondary }}
          >
            Route
          </label>
          <select
            id="attendance-route-filter"
            value={routeId}
            disabled={disabled || routesStatus !== "ready" || noRoutes}
            onChange={(event) => onRouteChange(event.target.value)}
            className="max-w-full disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{
              borderRadius: radius.md,
              padding: `${spacing.sm} ${spacing.md}`,
              minHeight: sizing.tapTarget,
              border: `1px solid ${darkTheme.surface.inputBorder}`,
              backgroundColor: darkTheme.surface.input,
              color: darkTheme.text.primary,
              fontFamily: typography.fontFamily.serif,
              outlineColor: colors.primary[500],
            }}
          >
            <option value="">All routes</option>
            {routes.map((route) => (
              <option key={route.id} value={route.id}>
                {route.name}
              </option>
            ))}
          </select>
          {routeHint}
        </div>

        <Button type="submit" disabled={disabled} style={minTarget}>
          Show records
        </Button>
      </form>
    </Card>
  );
}
