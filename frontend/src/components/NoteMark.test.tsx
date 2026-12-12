import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { NoteMark } from "./NoteMark";
import { renderInRouter } from "../test/render";

const NOTE = "Check the label says 100% buckwheat.\nMany brands are mostly wheat.";

describe("NoteMark", () => {
  it("is a closed button named for its ingredient", () => {
    renderInRouter(<NoteMark note={NOTE} name="soba noodles" ingredientKey="soba-noodle" />);

    const mark = screen.getByRole("button", { name: "Note about soba noodles" });
    expect(mark).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText(/buckwheat/)).not.toBeInTheDocument();
  });

  it("shows the note and a link to edit it on the ingredient's page", async () => {
    renderInRouter(<NoteMark note={NOTE} name="soba noodles" ingredientKey="soba-noodle" />);

    await userEvent.click(screen.getByRole("button", { name: "Note about soba noodles" }));

    const note = screen.getByRole("note");
    expect(note).toHaveTextContent("Check the label says 100% buckwheat.");
    expect(note).toHaveTextContent("Many brands are mostly wheat.");
    expect(screen.getByRole("link", { name: "Edit note" })).toHaveAttribute(
      "href",
      "/ingredients/soba-noodle",
    );
    expect(screen.getByRole("button", { name: "Note about soba noodles" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("offers no edit link without a key", async () => {
    renderInRouter(<NoteMark note={NOTE} name="soba noodles" />);

    await userEvent.click(screen.getByRole("button", { name: "Note about soba noodles" }));

    expect(screen.queryByRole("link", { name: "Edit note" })).not.toBeInTheDocument();
  });

  it("closes on Escape and gives focus back to the mark", async () => {
    renderInRouter(<NoteMark note={NOTE} name="soba noodles" ingredientKey="soba-noodle" />);
    const mark = screen.getByRole("button", { name: "Note about soba noodles" });

    await userEvent.click(mark);
    await userEvent.keyboard("{Escape}");

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(mark).toHaveFocus();
  });

  it("closes on a click elsewhere", async () => {
    renderInRouter(
      <div>
        <NoteMark note={NOTE} name="soba noodles" ingredientKey="soba-noodle" />
        <p>elsewhere</p>
      </div>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Note about soba noodles" }));
    fireEvent.pointerDown(screen.getByText("elsewhere"));

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("does not pass its click on to a row it sits in", async () => {
    let clicks = 0;
    renderInRouter(
      <div onClick={() => (clicks += 1)}>
        <NoteMark note={NOTE} name="soba noodles" />
      </div>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Note about soba noodles" }));

    expect(clicks).toBe(0);
  });
});
