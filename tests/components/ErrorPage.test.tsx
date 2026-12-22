/**
 * @jest-environment jsdom
 */
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import ErrorPage from "@/app/error";

describe("ErrorPage", () => {
  it("tells the visitor what happened and offers a way forward", () => {
    render(<ErrorPage />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This page could not be loaded",
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});
