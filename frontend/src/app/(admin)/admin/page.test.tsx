import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import AdminHome from "./page";

afterEach(cleanup);

it("has a home card that opens the transport overview", () => {
  render(<AdminHome />);

  expect(screen.getByRole("link", { name: /Open transport overview$/ })).toHaveAttribute("href", "/admin/transport");
});

it("has a home card that opens attendance and audit", () => {
  render(<AdminHome />);

  expect(screen.getByRole("link", { name: /Open attendance and audit$/ })).toHaveAttribute("href", "/admin/attendance");
});
