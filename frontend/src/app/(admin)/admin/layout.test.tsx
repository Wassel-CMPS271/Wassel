import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdminLayout from "./layout";

let pathname = "/admin/transport";
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => pathname }));

afterEach(() => {
  pathname = "/admin/transport";
  cleanup();
  vi.unstubAllGlobals();
});

function signedInAsAdmin() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: "a", email: "admin@example.invalid", role: "ADMIN", schoolId: "s" }),
    })),
  );
}

it("lists Transport first in the navigation and marks it current on its own path", async () => {
  signedInAsAdmin();
  render(<AdminLayout>x</AdminLayout>);

  const nav = await screen.findByRole("navigation", { name: "Admin navigation" });
  const links = nav.querySelectorAll("a");
  expect(links[0]).toHaveTextContent("Transport");
  expect(links[0]).toHaveAttribute("href", "/admin/transport");
  expect(links[0]).toHaveAttribute("aria-current", "page");
  expect(links[1]).not.toHaveAttribute("aria-current");
});

it("lists Attendance second in the navigation, linking to /admin/attendance", async () => {
  signedInAsAdmin();
  render(<AdminLayout>x</AdminLayout>);

  const nav = await screen.findByRole("navigation", { name: "Admin navigation" });
  const links = nav.querySelectorAll("a");
  expect(links[1]).toHaveTextContent("Attendance");
  expect(links[1]).toHaveAttribute("href", "/admin/attendance");
});

it("makes every admin navigation link at least the 44px tap size", async () => {
  signedInAsAdmin();
  render(<AdminLayout>x</AdminLayout>);

  const nav = await screen.findByRole("navigation", { name: "Admin navigation" });
  for (const link of Array.from(nav.querySelectorAll("a"))) {
    expect(link).toHaveStyle({ minHeight: "44px" });
  }
});

it("lists Platform health in the navigation, and marks it current on its own path only", async () => {
  signedInAsAdmin();
  pathname = "/admin/health";
  render(<AdminLayout>x</AdminLayout>);

  const nav = await screen.findByRole("navigation", { name: "Admin navigation" });
  const health = within(nav).getByRole("link", { name: "Platform health" });
  expect(health).toHaveAttribute("href", "/admin/health");
  expect(health).toHaveAttribute("aria-current", "page");
  expect(within(nav).getByRole("link", { name: "Transport" })).not.toHaveAttribute("aria-current");
});
