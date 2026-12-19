import { fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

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

  describe("where the note opens", () => {
    afterEach(() => vi.restoreAllMocks());

    /** Put the mark `top` pixels down an 800px window, with the note 120px tall. */
    function place(top: number) {
      vi.spyOn(window, "innerHeight", "get").mockReturnValue(800);
      vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.dataset.slot === "tab-bar") return { top: 700 } as DOMRect;
        const height = this.classList.contains("note-popover") ? 120 : 16;
        return { top, bottom: top + height, left: 40, right: 56, width: 16, height, x: 40, y: top, toJSON() {} } as DOMRect;
      });
      vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(120);
    }

    it("opens under the mark when there is room", async () => {
      place(100);
      renderInRouter(<NoteMark note={NOTE} name="soba noodles" />);

      await userEvent.click(screen.getByRole("button", { name: "Note about soba noodles" }));

      expect(screen.getByRole("note").style.top).toBe("122px");
    });

    it("opens above the mark near the bottom of the screen", async () => {
      place(740);
      renderInRouter(<NoteMark note={NOTE} name="soba noodles" />);

      await userEvent.click(screen.getByRole("button", { name: "Note about soba noodles" }));

      expect(screen.getByRole("note").style.top).toBe(`${740 - 6 - 120}px`);
    });

    it("stays clear of the tab bar along the bottom", async () => {
      place(600);
      const bar = document.createElement("nav");
      bar.dataset.slot = "tab-bar";
      document.body.append(bar);
      renderInRouter(<NoteMark note={NOTE} name="soba noodles" />);

      await userEvent.click(screen.getByRole("button", { name: "Note about soba noodles" }));

      expect(screen.getByRole("note").style.top).toBe(`${600 - 6 - 120}px`);
      bar.remove();
    });
  });
});
