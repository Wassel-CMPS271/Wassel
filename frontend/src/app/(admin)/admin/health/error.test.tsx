import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import HealthError from "./error";

afterEach(cleanup);

it("says the screen went wrong and renders it afresh on Try again", () => {
  const reset = vi.fn();
  render(<HealthError reset={reset} />);

  expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong showing platform health.");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(reset).toHaveBeenCalledTimes(1);
});
