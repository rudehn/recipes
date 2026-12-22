import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import StyleguidePage from "./StyleguidePage";
import { renderInRouter } from "../test/render";

describe("StyleguidePage", () => {
  it("lists the tokens it read out of the stylesheet", () => {
    // The point of parsing the stylesheet is that this page cannot fall behind
    // it. If the token block is ever restructured, this is what notices.
    renderInRouter(<StyleguidePage />);

    expect(screen.getByText("--accent")).toBeInTheDocument();
    expect(screen.getByText("--space-16")).toBeInTheDocument();
    expect(screen.getByText("--green-soft")).toBeInTheDocument();
  });

  it("groups them under the headings the stylesheet gives them", () => {
    renderInRouter(<StyleguidePage />);

    expect(screen.getByRole("heading", { name: "Space" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Layering" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Radius" })).toBeInTheDocument();
  });

  it("leaves the controls to the design system's Storybook", () => {
    // The last control demo was the chips, now the design system's Badge.
    renderInRouter(<StyleguidePage />);

    expect(screen.queryByRole("heading", { name: "Chips" })).not.toBeInTheDocument();
  });
});
