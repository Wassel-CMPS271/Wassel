import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import TransportError from "./error";

afterEach(cleanup);

it("says the screen went wrong and renders it afresh on Try again", () => {
  const reset = vi.fn();
  render(<TransportError reset={reset} />);

  expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong showing the transport overview.");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(reset).toHaveBeenCalledTimes(1);
});
