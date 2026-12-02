import type { ComponentType } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { CalendarIcon, ClockIcon, MailIcon, PulseIcon, RouteIcon, StudentIcon } from "@/components/ui/icons";
import { colors, darkTheme, radius, spacing } from "@/styles/tokens";

interface Feature {
  title: string;
  description: string;
  href?: string;
  cta?: string;
  Icon: ComponentType<{ size?: number }>;
}

const FEATURES: Feature[] = [
  {
    title: "Transport today",
    description:
      "See every route's runs for a day and how many students were picked up, dropped off, not present or absent.",
    href: "/admin/transport",
    cta: "Open transport overview",
    Icon: RouteIcon,
  },
  {
    title: "Attendance and audit",
    description:
      "See who was picked up and dropped off over a date range, every recorded tap, and download the day totals as CSV.",
    href: "/admin/attendance",
    cta: "Open attendance and audit",
    Icon: StudentIcon,
  },
  {
    title: "School times",
    description:
      "Set when students arrive at school and when they are dismissed. Route planning treats both as fixed.",
    href: "/admin/school-times",
    cta: "Open school times",
    Icon: ClockIcon,
  },
  {
    title: "School calendar",
    description:
      "Add holidays and mark half-days so routes are planned around the days school is closed or ends early.",
    href: "/admin/calendar",
    cta: "Open school calendar",
    Icon: CalendarIcon,
  },
  {
    title: "Head of transportation",
    description:
      "Invite the person who will manage day-to-day transport: routes, drivers, and vehicles.",
    href: "/admin/head-of-transport",
    cta: "Invite head of transportation",
    Icon: MailIcon,
  },
  {
    title: "Platform health",
    description:
      "See whether the platform is healthy: requests, response time, server errors, sign-in problems and email delivery since the last restart.",
    href: "/admin/health",
    cta: "Open platform health",
    Icon: PulseIcon,
  },
];

export default function Page() {
  return (
    <main style={{ padding: spacing.xl, maxWidth: "1024px" }}>
      <header style={{ marginBottom: spacing.xl }}>
        <p
          className="text-xs font-medium uppercase tracking-wider"
          style={{ color: colors.accent[300], marginBottom: spacing.xs }}
        >
          Overview
        </p>
        <h1 className="text-3xl font-semibold" style={{ color: darkTheme.text.primary }}>
          School administration
        </h1>
        <p className="text-base" style={{ color: darkTheme.text.secondary, marginTop: spacing.xs }}>
          Configure how your school runs.
        </p>
      </header>

      <ul
        role="list"
        className="grid sm:grid-cols-2"
        style={{ gap: spacing.md, padding: 0, margin: 0 }}
      >
        {FEATURES.map(({ title, description, href, cta, Icon }) => (
          <li key={title} className="list-none">
            {href ? (
              <Link
                href={href}
                className="block h-full rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                style={{ outlineColor: colors.primary[400] }}
              >
                <Card className="h-full flex flex-col">
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center justify-center"
                    style={{
                      width: "40px",
                      height: "40px",
                      borderRadius: radius.lg,
                      marginBottom: spacing.md,
                      backgroundColor: "rgba(26, 86, 255, 0.14)",
                      color: colors.primary[300],
                    }}
                  >
                    <Icon size={20} />
                  </span>
                  <h2
                    className="text-lg font-semibold"
                    style={{ color: darkTheme.text.primary, marginBottom: spacing.xs }}
                  >
                    {title}
                  </h2>
                  <p
                    className="text-sm flex-1"
                    style={{ color: darkTheme.text.secondary, marginBottom: spacing.md }}
                  >
                    {description}
                  </p>
                  <span className="text-sm font-medium" style={{ color: colors.primary[300] }}>
                    {cta} <span aria-hidden="true">→</span>
                  </span>
                </Card>
              </Link>
            ) : (
              <Card
                className="h-full flex flex-col"
                style={{
                  borderStyle: "dashed",
                  boxShadow: "none",
                  backgroundColor: "rgba(20, 22, 29, 0.5)",
                }}
              >
                <span
                  aria-hidden="true"
                  className="inline-flex items-center justify-center"
                  style={{
                    width: "40px",
                    height: "40px",
                    borderRadius: radius.lg,
                    marginBottom: spacing.md,
                    backgroundColor: "rgba(255, 255, 255, 0.05)",
                    color: darkTheme.text.muted,
                  }}
                >
                  <Icon size={20} />
                </span>
                <h2
                  className="text-lg font-semibold"
                  style={{ color: darkTheme.text.secondary, marginBottom: spacing.xs }}
                >
                  {title}
                </h2>
                <p
                  className="text-sm flex-1"
                  style={{ color: darkTheme.text.muted, marginBottom: spacing.md }}
                >
                  {description}
                </p>
                <span
                  className="self-start text-xs font-medium"
                  style={{
                    padding: `2px ${spacing.sm}`,
                    borderRadius: radius.full,
                    backgroundColor: "rgba(255, 255, 255, 0.06)",
                    color: darkTheme.text.muted,
                  }}
                >
                  Coming soon
                </span>
              </Card>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
