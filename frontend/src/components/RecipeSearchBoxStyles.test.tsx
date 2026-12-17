/**
 * The recipe search box drawn by the design system's Combobox and Tailwind.
 *
 * Nothing it renders, in the field or in the dropdown, is still drawn by the
 * old stylesheet. A token's truncation and its x's touch target are the
 * design system Chip's own; the box's own controls are sized here.
 */

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { EMPTY_SEARCH, type Search } from "../recipeSearch";
import { mockBackend } from "../test/backend";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";
import { RecipeSearchBox } from "./RecipeSearchBox";

function setup(initial: Search = EMPTY_SEARCH) {
  mockBackend({
    "GET /api/recipes/searches": () => [
      { signature: "s", text: "", tags: ["dinner"], ingredients: [], on_sale: false },
    ],
    "GET /api/recipes/suggest": () => ({
      ingredients: [{ key: "chives", name: "chives", count: 1 }],
      tags: [{ name: "chinese", count: 2 }],
      recipes: [{ id: 42, title: "Chicken Fried Rice" }],
    }),
  });
  function Harness() {
    const [search, setSearch] = useState(initial);
    const [draft, setDraft] = useState("");
    return (
      <RecipeSearchBox
        search={search}
        onChange={setSearch}
        draft={draft}
        onDraft={setDraft}
        onChooseRecipe={() => {}}
      />
    );
  }
  const user = userEvent.setup({ delay: null });
  const { container } = render(<Harness />);
  const box = screen.getByRole("combobox", { name: "Search recipes" });
  return { user, box, container, field: box.closest<HTMLElement>("[role=group]")! };
}

describe("the recipe search box", () => {
  it("draws no old class in the field or the dropdown, recent or suggested", async () => {
    const { user, box, container } = setup({ ...EMPTY_SEARCH, tags: ["dinner"], text: "soup" });
    await user.click(box);
    await screen.findByText("Recent searches");
    expect(oldClassesIn(container)).toEqual([]);
    expect(oldClassesIn(screen.getByRole("listbox"))).toEqual([]);

    await user.type(box, "chi");
    await screen.findByText("Ingredient");
    expect(oldClassesIn(screen.getByRole("listbox"))).toEqual([]);
    expectNoBrowserMargins(document.body);
  });

  it("makes Clear and a recent search's forget button fingertip-sized on any touch screen", async () => {
    // Keyed on the pointer, not the width, so a tablet held wide gets them too.
    const { user, box } = setup({ ...EMPTY_SEARCH, tags: ["dinner"] });
    const clear = screen.getByRole("button", { name: "Clear" });
    expect(clear).toHaveClass("pointer-coarse:min-h-11", "pointer-coarse:min-w-11");
    expect(clear.className).not.toMatch(/\bphone:/);
    await user.click(box);
    const forget = await screen.findByRole("button", { name: "Forget dinner" });
    expect(forget).toHaveClass("pointer-coarse:size-11");
    expect(forget.className).not.toMatch(/\bphone:/);
  });
});
