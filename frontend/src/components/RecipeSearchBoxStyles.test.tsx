/**
 * The recipe search box drawn by the design system's Combobox and Tailwind.
 *
 * Nothing it renders, in the field or in the dropdown, is still drawn by the
 * old stylesheet, and the layout the old rules gave it is pinned here.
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

  it("wraps the typing by its least width, keeping Clear on its line", () => {
    // A text field's own width is about twenty characters; wrapped by that,
    // Clear dropped to a line of its own under a phone's tokens.
    const { field } = setup({ ...EMPTY_SEARCH, tags: ["dinner"] });
    expect(field).toHaveClass("[&_input]:basis-30");
  });

  it("cuts a long token short rather than letting it run past the field", () => {
    const { field } = setup({ ...EMPTY_SEARCH, text: "a sentence far too long for one token" });
    expect(field).toHaveClass("min-w-0", "[&_span:has(>button)]:max-w-full");
    expect(screen.getByTitle("“a sentence far too long for one token”")).toHaveClass("truncate");
  });

  it("gives a token's x a 32px reach on a phone without making the token taller", () => {
    // 20px of button and 6px past it on every side.
    const { field } = setup({ ...EMPTY_SEARCH, tags: ["dinner"] });
    expect(field).toHaveClass(
      "phone:[&_span>button]:relative",
      "phone:[&_span>button]:after:absolute",
      "phone:[&_span>button]:after:-inset-1.5",
    );
  });

  it("makes Clear and a recent search's forget button fingertip-sized on a phone", async () => {
    const { user, box } = setup({ ...EMPTY_SEARCH, tags: ["dinner"] });
    expect(screen.getByRole("button", { name: "Clear" })).toHaveClass(
      "phone:min-h-11",
      "phone:min-w-11",
    );
    await user.click(box);
    expect(await screen.findByRole("button", { name: "Forget dinner" })).toHaveClass("phone:size-11");
  });
});
