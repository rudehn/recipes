import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import type { RecentSearch, SearchSuggestions } from "../api";
import { EMPTY_SEARCH, type Search } from "../recipeSearch";
import { mockBackend } from "../test/backend";
import { RecipeSearchBox } from "./RecipeSearchBox";

const RECENT: RecentSearch[] = [
  { signature: "sig-dinner-sale", text: "", tags: ["dinner"], ingredients: [], on_sale: true },
  {
    signature: "sig-ground-beef",
    text: "",
    tags: ["blackstone"],
    ingredients: [{ key: "ground-beef", name: "ground beef" }],
    on_sale: false,
  },
];

const CHI: SearchSuggestions = {
  ingredients: [
    { key: "chicken-thighs", name: "chicken thighs", count: 5 },
    { key: "chives", name: "chives", count: 1 },
  ],
  tags: [{ name: "chinese", count: 2 }],
  recipes: [{ id: 42, title: "Chicken Fried Rice" }],
};

/** The box as a page holds it: it owns the search and the draft, the box reports. */
function setup({
  initial = EMPTY_SEARCH,
  recent = RECENT,
  suggestions = CHI,
  quietFocus,
}: {
  initial?: Search;
  recent?: RecentSearch[];
  suggestions?: SearchSuggestions;
  quietFocus?: boolean;
} = {}) {
  const backend = mockBackend({
    "GET /api/recipes/searches": () => recent,
    "DELETE /api/recipes/searches": () => undefined,
    "GET /api/recipes/suggest": () => suggestions,
  });
  const onChooseRecipe = vi.fn();
  const seen: Search[] = [];
  function Harness() {
    const [search, setSearch] = useState(initial);
    const [draft, setDraft] = useState("");
    seen.push(search);
    return (
      <RecipeSearchBox
        search={search}
        onChange={setSearch}
        draft={draft}
        onDraft={setDraft}
        onChooseRecipe={onChooseRecipe}
        quietFocus={quietFocus}
      />
    );
  }
  const user = userEvent.setup({ delay: null });
  render(<Harness />);
  return {
    user,
    backend,
    onChooseRecipe,
    box: screen.getByRole("combobox", { name: "Search recipes" }),
    search: () => seen[seen.length - 1],
  };
}

/** The row the arrow keys are on: the one the field points assistive technology to. */
function expectHighlighted(box: HTMLElement, option: HTMLElement) {
  expect(option.id).not.toBe("");
  expect(box).toHaveAttribute("aria-activedescendant", option.id);
}

/** The dropdown's groups, by the heading each is labelled by. */
function groups(): string[] {
  const list = screen.getByRole("listbox");
  return within(list)
    .getAllByRole("group")
    .map((g) => document.getElementById(g.getAttribute("aria-labelledby") ?? "")?.textContent ?? "");
}

function options(): string[] {
  const list = screen.queryByRole("listbox");
  return list ? within(list).getAllByRole("option").map((o) => o.textContent ?? "") : [];
}

describe("RecipeSearchBox", () => {
  it("shows recent searches when the empty box is focused", async () => {
    const { user, backend, box } = setup();
    expect(backend.requestsTo("GET /api/recipes/searches")).toHaveLength(0);

    await user.click(box);

    expect(await screen.findByText("Recent searches")).toBeInTheDocument();
    expect(options()).toEqual(["↺dinner · on sale", "↺blackstone · 🥕 ground beef"]);
    expect(backend.requestsTo("GET /api/recipes/searches")[0].searchParams.get("limit")).toBe("5");
  });

  it("quiet focus, then ArrowDown, shows Recent searches", async () => {
    // A dialog opened to search gives the box its first focus: nothing opens
    // over the dialog until the reader asks, and the keyboard can ask.
    const { user, box } = setup({ quietFocus: true });
    act(() => box.focus());
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    await user.keyboard("{ArrowDown}");

    expect(await screen.findByText("Recent searches")).toBeInTheDocument();
  });

  it("leaves an Escape straight after a quiet focus to the dialog", async () => {
    const { user, box } = setup({ quietFocus: true });
    const dialogHeard = vi.fn();
    const listen = (e: KeyboardEvent) => e.key === "Escape" && dialogHeard();
    document.addEventListener("keydown", listen);
    act(() => box.focus());

    await user.keyboard("{Escape}");

    document.removeEventListener("keydown", listen);
    expect(dialogHeard).toHaveBeenCalledTimes(1);
  });

  it("names its list Suggestions", async () => {
    const { user, box } = setup();
    await user.click(box);
    expect(await screen.findByRole("listbox", { name: "Suggestions" })).toBeInTheDocument();
  });

  it("says where searches come from when there is no history", async () => {
    const { user, box } = setup({ recent: [] });
    await user.click(box);
    expect(await screen.findByText(/Searches you open a recipe from show up here/)).toBeInTheDocument();
  });

  it("replaces the box's contents with a chosen recent search", async () => {
    const { user, box, search } = setup({
      initial: { ...EMPTY_SEARCH, text: "soup" },
    });
    await user.click(box);
    await user.click(await screen.findByRole("option", { name: /blackstone/ }));

    expect(search()).toEqual({
      text: "",
      tags: ["blackstone"],
      ingredients: [{ key: "ground-beef", name: "ground beef" }],
      onSale: false,
      meal: null,
      maxMinutes: null,
    });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("keeps the meal and time filters when a recent search is chosen", async () => {
    const { user, box, search } = setup({
      initial: { ...EMPTY_SEARCH, meal: "dinner", maxMinutes: 30 },
    });
    await user.click(box);
    await user.click(await screen.findByRole("option", { name: /blackstone/ }));

    expect(search()).toMatchObject({ tags: ["blackstone"], meal: "dinner", maxMinutes: 30 });
  });

  it("forgets a recent search with its ✕", async () => {
    const { user, backend, box, search } = setup();
    await user.click(box);
    await screen.findByText("Recent searches");

    await user.click(screen.getByRole("button", { name: "Forget dinner · on sale" }));

    await waitFor(() => expect(backend.requestsTo("DELETE /api/recipes/searches")).toHaveLength(1));
    expect(backend.requestsTo("DELETE /api/recipes/searches")[0].searchParams.get("signature")).toBe(
      "sig-dinner-sale",
    );
    expect(options()).toEqual(["↺blackstone · 🥕 ground beef"]);
    expect(search()).toEqual(EMPTY_SEARCH);
  });

  it("forgets the highlighted recent search with Delete, keeping the highlight in the list", async () => {
    const { user, backend, box } = setup({
      recent: [
        ...RECENT,
        { signature: "sig-soup", text: "soup", tags: [], ingredients: [], on_sale: false },
      ],
    });
    await user.click(box);
    await screen.findByText("Recent searches");

    await user.keyboard("{ArrowDown}{Delete}");
    expect(backend.requestsTo("DELETE /api/recipes/searches")[0].searchParams.get("signature")).toBe(
      "sig-dinner-sale",
    );
    expect(options()).toEqual(["↺blackstone · 🥕 ground beef", "↺“soup”"]);
    expectHighlighted(box, screen.getByRole("option", { name: /blackstone/ }));

    // Past the last row there is nothing to slide in: the highlight goes back
    // to the typing, and Up finds the row that is last now.
    await user.keyboard("{ArrowDown}{Delete}");
    expect(options()).toEqual(["↺blackstone · 🥕 ground beef"]);
    expect(box).not.toHaveAttribute("aria-activedescendant");
    await user.keyboard("{ArrowUp}");
    expectHighlighted(box, screen.getByRole("option", { name: /blackstone/ }));
  });

  it("switches to grouped suggestions as you type", async () => {
    const { user, backend, box } = setup();
    await user.type(box, "chi");

    await screen.findByText("Ingredient");
    // A search is for a dish more often than for what goes in one.
    // The Search for row stands apart, under no heading.
    expect(groups()).toEqual(["Recipe", "Tag", "Ingredient", ""]);
    expect(options()).toEqual([
      "Chicken Fried Rice",
      "#chinese2 recipes",
      "🥕chicken thighs5 recipes",
      "🥕chives1 recipe",
      "Search for “chi”",
    ]);
    const marks = Array.from(document.querySelectorAll("mark")).map((m) => m.textContent);
    expect(marks).toEqual(["Chi", "chi", "chi", "chi"]);
    // Keystrokes may straddle a debounce window; the last ask is the settled one.
    expect(backend.requestsTo("GET /api/recipes/suggest").at(-1)?.searchParams.get("text")).toBe(
      "chi",
    );
  });

  it("asks for suggestions given the tokens already in the box", async () => {
    const { user, backend, box } = setup({ initial: { ...EMPTY_SEARCH, tags: ["dinner"] } });
    await user.type(box, "chi");
    await screen.findByText("Ingredient");
    expect(backend.requestsTo("GET /api/recipes/suggest").at(-1)?.searchParams.getAll("tag")).toEqual([
      "dinner",
    ]);
  });

  it("adds a picked ingredient as a token and clears the typing", async () => {
    const { user, box, search } = setup();
    await user.type(box, "chi");
    await user.click(await screen.findByRole("option", { name: /chicken thighs/ }));

    expect(search().ingredients).toEqual([{ key: "chicken-thighs", name: "chicken thighs" }]);
    expect(box).toHaveValue("");
    expect(screen.getByRole("button", { name: "Remove chicken thighs" })).toBeInTheDocument();
  });

  it("adds a picked tag as a token", async () => {
    const { user, box, search } = setup();
    await user.type(box, "chi");
    await user.click(await screen.findByRole("option", { name: /chinese/ }));

    expect(search().tags).toEqual(["chinese"]);
    expect(box).toHaveValue("");
  });

  it("turns typed text into one text token on Enter, replacing an earlier one", async () => {
    const { user, box, search } = setup({ initial: { ...EMPTY_SEARCH, text: "soup" } });
    expect(screen.getByRole("button", { name: "Remove “soup”" })).toBeInTheDocument();

    await user.type(box, "egg roll{Enter}");

    expect(search().text).toBe("egg roll");
    expect(box).toHaveValue("");
    expect(screen.queryByRole("button", { name: "Remove “soup”" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove “egg roll”" })).toBeInTheDocument();
  });

  it("makes a text token on Enter even when the typing names a tag exactly", async () => {
    const { user, box, search } = setup();
    await user.type(box, "chinese");
    await screen.findByRole("option", { name: /chinese/ });

    await user.keyboard("{Enter}");

    expect(search()).toEqual({ ...EMPTY_SEARCH, text: "chinese" });
  });

  it("says what to search by, and is named for what it does", () => {
    const { box } = setup();
    expect(box).toHaveAttribute("placeholder", "Search by name or ingredient");
  });

  it("turns the typing into a text token from the Search for row", async () => {
    const { user, box, search } = setup();
    await user.type(box, "chi");
    await user.click(await screen.findByRole("option", { name: "Search for “chi”" }));
    expect(search().text).toBe("chi");
    expect(box).toHaveValue("");
  });

  it("opens a recipe picked from the suggestions", async () => {
    const { user, box, onChooseRecipe, search } = setup();
    await user.type(box, "chi");
    await user.click(await screen.findByRole("option", { name: "Chicken Fried Rice" }));

    expect(onChooseRecipe).toHaveBeenCalledWith(42);
    expect(search()).toEqual(EMPTY_SEARCH);
  });

  it("moves through suggestions with the arrow keys", async () => {
    const { user, box, search } = setup();
    await user.type(box, "chi");
    await screen.findByText("Ingredient");

    await user.keyboard("{ArrowDown}{ArrowDown}");
    expectHighlighted(box, screen.getByRole("option", { name: /chinese/ }));

    // Up from the first row goes back to the typing, and once more wraps to
    // the last row: the Search for row.
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(box).not.toHaveAttribute("aria-activedescendant");
    await user.keyboard("{ArrowUp}");
    expectHighlighted(box, screen.getByRole("option", { name: "Search for “chi”" }));

    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{Enter}");
    expect(search().tags).toEqual(["chinese"]);
  });

  it("removes the last token with Backspace on an empty box", async () => {
    const { user, box, search } = setup({
      initial: { ...EMPTY_SEARCH, tags: ["dinner"], onSale: true },
    });
    await user.click(box);
    await user.keyboard("{Backspace}");
    expect(search().onSale).toBe(false);
    expect(search().tags).toEqual(["dinner"]);
    await user.keyboard("{Backspace}");
    expect(search().tags).toEqual([]);
  });

  it("does not take Backspace for a token while there is typing", async () => {
    const { user, box, search } = setup({ initial: { ...EMPTY_SEARCH, tags: ["dinner"] } });
    await user.type(box, "a{Backspace}");
    expect(search().tags).toEqual(["dinner"]);
  });

  it("removes a token with its ✕ and clears everything with Clear", async () => {
    const { user, box, search } = setup({
      initial: { ...EMPTY_SEARCH, text: "soup", tags: ["dinner", "quick"] },
    });
    await user.click(screen.getByRole("button", { name: "Remove dinner" }));
    expect(search().tags).toEqual(["quick"]);

    await user.type(box, "ab");
    // While the dropdown is open the field's other controls are hidden from
    // assistive technology, so only the field and the list are read; a
    // pointer still reaches Clear.
    await user.click(screen.getByText("Clear", { selector: "button" }));
    expect(search()).toEqual(EMPTY_SEARCH);
    expect(box).toHaveValue("");
  });

  it("removes a token by its remove button and returns focus to the search", async () => {
    const { user, box, search } = setup({ initial: { ...EMPTY_SEARCH, tags: ["vegetarian", "quick"] } });
    await user.click(screen.getByRole("button", { name: "Remove vegetarian" }));
    expect(search().tags).toEqual(["quick"]);
    expect(screen.queryByRole("button", { name: "Remove vegetarian" })).not.toBeInTheDocument();
    expect(box).toHaveFocus();
  });

  it("keeps an ingredient token in place when its name arrives, and apart from a namesake", () => {
    // The page names an ingredient from its key until the facets answer;
    // the token is the same token either way. Two ingredients can share a
    // name, and each is still its own token.
    mockBackend({});
    const props = { onChange: vi.fn(), draft: "", onDraft: vi.fn(), onChooseRecipe: vi.fn() };
    const searchWith = (ingredients: { key: string; name: string }[]): Search => ({
      ...EMPTY_SEARCH,
      ingredients,
    });
    const { rerender } = render(
      <RecipeSearchBox {...props} search={searchWith([{ key: "chicken-thigh", name: "chicken thigh" }])} />,
    );
    // A token is what holds its remove button.
    const before = screen.getByRole("button", { name: "Remove chicken thigh" }).parentElement;

    rerender(
      <RecipeSearchBox {...props} search={searchWith([{ key: "chicken-thigh", name: "chicken thighs" }])} />,
    );
    expect(screen.getByRole("button", { name: "Remove chicken thighs" }).parentElement).toBe(before);

    rerender(
      <RecipeSearchBox
        {...props}
        search={searchWith([
          { key: "scallion", name: "green onion" },
          { key: "green-onion", name: "green onion" },
        ])}
      />,
    );
    expect(screen.getAllByRole("button", { name: "Remove green onion" })).toHaveLength(2);
  });

  it("closes the dropdown on Escape", async () => {
    const { user, box } = setup();
    await user.click(box);
    await screen.findByRole("listbox");
    expect(box).toHaveAttribute("aria-expanded", "true");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-expanded", "false");
  });

  it("keeps the typing when the dropdown closes, since the page filters by it", async () => {
    const { user, box } = setup();
    await user.type(box, "chi");
    await screen.findByText("Ingredient");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(box).toHaveValue("chi");

    await user.click(box);
    await screen.findByText("Ingredient");
    await user.click(document.body);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(box).toHaveValue("chi");
  });
});
