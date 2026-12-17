/**
 * An ingredient's page drawn in Tailwind and the design system, card by card.
 *
 * Each card, and the header with its staple panel, renders no class the old
 * stylesheet still draws, and sets its own box on every paragraph and list,
 * since preflight is off. The page draws its own header, so not even the
 * page frame's header class is left.
 */

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { IngredientDetail, MergePreview } from "../api";
import { HttpError, mockBackend, type Routes } from "../test/backend";
import { ingredientDetail, ingredientLine, ingredientSummary, itemPrice, mergeSuggestion } from "../test/fixtures";
import { renderApp, type Route } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";

type User = ReturnType<typeof renderApp>["user"];

const cumin: IngredientDetail = ingredientDetail({
  key: "cumin",
  name: "cumin",
  note: "Toast it first.",
  also_called: ["ground cumin", "cumin powder"],
  merged: [
    { key: "ground-cumin", name: "ground cumin" },
    { key: "cumin-powder", name: "cumin powder" },
  ],
  recipe_count: 2,
  staple: { id: 7, name: "cumin", in_stock: true },
  lines: [
    ingredientLine({ ingredient_id: 11, recipe_id: 4, recipe_title: "Chili", name: "ground cumin", quantity: 2, unit: "tsp" }),
    ingredientLine({ ingredient_id: 12, recipe_id: 5, recipe_title: "Salsa", name: "cumin", quantity: 0.75, unit: "tsp" }),
  ],
  product: {
    status: "picked",
    product: itemPrice({ description: "Simple Truth Organic® Cage Free Large Brown Eggs Grade A 12 ct" }),
  },
});

const merged = { merged: { fromKey: "ground-cumin", fromName: "ground cumin", toKey: "cumin", toName: "cumin" } };

describe("the ingredient page's frame and first cards", () => {
  it.each<[string, Routes, Route, (user: User) => Promise<unknown>]>([
    [
      "a staple with a note, two merged names and a picked product",
      { "GET /api/ingredients/:key": cumin },
      "/ingredients/cumin",
      () => screen.findByRole("region", { name: "Priced as" }),
    ],
    [
      "no staple, pricing off",
      { "GET /api/ingredients/:key": { ...cumin, staple: null, product: null, note: null, merged: [] } },
      "/ingredients/cumin",
      () => screen.findByRole("button", { name: "Keep it as a staple" }),
    ],
    [
      "a product not priced",
      { "GET /api/ingredients/:key": { ...cumin, product: { status: "not_priced", product: null } } },
      "/ingredients/cumin",
      () => screen.findByText("Not priced, by you."),
    ],
    [
      "the merged banner and a refresh that failed",
      {
        "GET /api/ingredients/:key": (() => {
          let loads = 0;
          return () => (loads++ === 0 ? cumin : new HttpError(503, "The server is restarting."));
        })(),
        "PUT /api/pantry/:id": { ...cumin.staple, in_stock: false },
      },
      { pathname: "/ingredients/cumin", state: merged },
      async (user) => {
        await screen.findByText(/Merged ground cumin into cumin/);
        await user.click(screen.getByRole("button", { name: "Out of stock" }));
        return screen.findByText(/Showing the last version that loaded/);
      },
    ],
    [
      "a pantry change refused",
      {
        "GET /api/ingredients/:key": cumin,
        "DELETE /api/pantry/:id": new HttpError(502, "The server is having a moment."),
      },
      "/ingredients/cumin",
      async (user) => {
        await user.click(await screen.findByRole("button", { name: "Stop keeping it as a staple" }));
        return screen.findByRole("alert");
      },
    ],
  ])("draws the header, Note and Priced as cards with no old class, and no browser margins, with %s", async (_, routes, route, reach) => {
    mockBackend(routes);
    const { user } = renderApp(route);
    await reach(user);

    // The note is on every ingredient's page, so the loop below always checks something.
    expect(screen.getByRole("region", { name: "Note" })).toBeInTheDocument();
    const header = screen.getByRole("heading", { level: 1 }).closest("header")!;
    for (const card of [header, ...["Note", "Priced as"].map((name) => screen.queryByRole("region", { name }))]) {
      if (!card) continue;
      expect(oldClassesIn(card)).toEqual([]);
      expectNoBrowserMargins(card);
    }
  });
});

const rawRice = { fdc_id: 168877, description: "Rice, white, long-grain, raw", category: "Grains", per_100g: { kcal: 365, protein_g: 7, fat_g: 1, carbs_g: 80, sodium_mg: 5 } };

const rice: IngredientDetail = ingredientDetail({
  key: "rice",
  name: "Rice",
  foods: [
    { key: "rice", state: null, line_count: 1, status: "picked", food: rawRice },
    { key: "cooked-rice", state: "cooked", line_count: 0, status: "none", food: null },
  ],
  lines: [
    ingredientLine({ ingredient_id: 21, recipe_title: "The " + "Longest".repeat(6) + " Weeknight Chicken Curry", name: "rice", issue: "no_amount", quantity: null, unit: null }),
    ingredientLine({ ingredient_id: 22, recipe_title: "Fried rice", name: "Supercalifragilisticexpialidociousricegrain", source_line: "2 cups day-old rice" }),
  ],
});

/** The Counted as and Used in cards, which every ingredient's page has. */
function nutritionAndUsedIn() {
  const cards = ["Counted as", "Used in"].map((name) => screen.getByRole("region", { name }));
  expect(cards).toHaveLength(2);
  return cards;
}

describe("the Counted as and Used in cards", () => {
  it.each<[string, IngredientDetail, (user: User) => Promise<unknown>]>([
    ["one food", cumin, async () => {}],
    ["a food and a cooked food, one picked and one unused, and lines with and without issues", rice, async () => {}],
    [
      "a fixer open with the website's line and a refused quantity",
      rice,
      async (user) => {
        await user.click(screen.getAllByRole("button", { name: "Edit line" })[1]);
        await user.type(screen.getByRole("textbox", { name: "Quantity" }), "lots");
        await user.click(screen.getByRole("button", { name: "Save" }));
        return screen.findByText("Quantities are numbers or fractions like 1 1/2.");
      },
    ],
    ["no lines (a staple only)", { ...cumin, lines: [], recipe_count: 0 }, () => screen.findByText(/No recipe uses it/)],
  ])("draws with no old class, and no browser margins, with %s", async (_, detail, reach) => {
    mockBackend({ "GET /api/ingredients/:key": detail });
    const { user } = renderApp(`/ingredients/${detail.key}`);
    await screen.findByRole("region", { name: "Used in" });
    await reach(user);

    for (const card of nutritionAndUsedIn()) {
      expect(oldClassesIn(card)).toEqual([]);
      expectNoBrowserMargins(card);
    }
  });
});

describe("the Used in card's heading", () => {
  it("is as tall as its text when it has no action, as other cards' headings are", async () => {
    mockBackend({ "GET /api/ingredients/:key": { ...rice, lines: rice.lines.slice(0, 1) } });
    renderApp("/ingredients/rice");

    const heading = await screen.findByRole("heading", { level: 2, name: /^Used in/ });
    expect(heading.parentElement!.parentElement).not.toHaveClass("min-h-(--control-height)");
  });

  it("keeps Re-read at the card's right, over the Edit lines, when a narrow card wraps it under the title", async () => {
    mockBackend({ "GET /api/ingredients/:key": rice });
    renderApp("/ingredients/rice");

    // Wrapped to the start, its padding set it in from the title above.
    expect(await screen.findByRole("button", { name: "Re-read all 2 lines" })).toHaveClass("ms-auto");
  });
});

describe("the side column's fact cards", () => {
  it("set their headings small, at the main cards' level", async () => {
    mockBackend({ "GET /api/ingredients/:key": { ...cumin, suggestions: [mergeSuggestion()] } });
    renderApp("/ingredients/cumin");
    await screen.findByRole("region", { name: "Priced as" });

    for (const name of ["Priced as", "Counted as", "Note", "Might be the same as"]) {
      const heading = within(screen.getByRole("region", { name })).getByRole("heading", { level: 2, name });
      expect(heading).toHaveClass("text-base");
      expect(heading).not.toHaveClass("text-xl");
    }
  });
});

describe("the line fixer", () => {
  it("gives a line's name the whole width in a narrow card, above its amount", async () => {
    mockBackend({ "GET /api/ingredients/:key": rice });
    const { user } = renderApp("/ingredients/rice");
    await user.click((await screen.findAllByRole("button", { name: "Edit line" }))[0]);

    // By the room its card has, so it reads the same in the side column as on a phone.
    const name = screen.getByRole("textbox", { name: "Name" });
    expect(name).toHaveClass("col-span-2", "row-start-1", "@md:col-span-3", "@md:row-start-auto");
    expect(name.parentElement).toHaveClass("grid", "grid-cols-2", "@md:grid-cols-5");
    expect(name.closest("form")).toHaveClass("@container");
  });
});

describe("the read-again dialog", () => {
  it("draws with no old class, and no browser margins, with changed and unchanged lines", async () => {
    mockBackend({
      "GET /api/ingredients/:key": cumin,
      "POST /api/recipe-ingredients/reread": [
        { id: 11, before: { id: 11, name: "ground cumin", quantity: 2, unit: "tsp" }, after: { id: 11, name: "cumin", quantity: 2, unit: "tsp" }, from_source: false },
        { id: 12, before: { id: 12, name: "cumin", quantity: 0.75, unit: "tsp" }, after: { id: 12, name: "cumin", quantity: 0.75, unit: "tsp" }, from_source: false },
      ],
    });
    const { user } = renderApp("/ingredients/cumin");
    await user.click(await screen.findByRole("button", { name: "Re-read all 2 lines" }));

    const dialog = await screen.findByRole("dialog", { name: "Read the lines again" });
    expect(within(dialog).getByText("unchanged")).toBeInTheDocument();
    expect(oldClassesIn(dialog)).toEqual([]);
    expectNoBrowserMargins(dialog);
  });
});

/** A preview with recipes, a staple question and a product the merge keeps. */
const preview: MergePreview = {
  from_key: "ground-cumin",
  from_name: "ground cumin",
  to_key: "cumin",
  to_name: "cumin",
  recipes: [{ id: 4, title: "Chili" }, { id: 5, title: "Salsa" }],
  product: {
    from_side: { product: itemPrice({ description: "Simple Truth Cumin", regular: 2.99 }), hand_picked: false, not_priced: false },
    to_side: { product: itemPrice({ description: "McCormick Ground Cumin", regular: 3.49 }), hand_picked: true, not_priced: false },
    keeps: "to",
  },
  food: null,
  staple: {
    from_side: { name: "Ground Cumin", in_stock: false },
    to_side: { name: "Cumin", in_stock: true },
    keeps: null,
  },
  needs: ["staple"],
};

const mergeRoutes: Routes = {
  "GET /api/ingredients/:key": cumin,
  "GET /api/ingredients": {
    ingredients: [ingredientSummary({ key: "cumin", name: "cumin" }), ingredientSummary({ key: "cumin-seed", name: "cumin seed" })],
    suggestions: [],
  },
  "POST /api/ingredients/merges/preview": preview,
};

describe("merging and unmerging", () => {
  it.each<[string, Routes, (user: User) => Promise<unknown>]>([
    [
      "the merge preview, with a staple question and a kept product",
      mergeRoutes,
      async (user) => {
        await user.click(screen.getByRole("button", { name: "Same as another ingredient…" }));
        await user.click(await screen.findByRole("button", { name: "cumin seed" }));
        return screen.findByRole("radiogroup", { name: "Which staple to keep?" });
      },
    ],
    [
      "a merge that failed",
      { ...mergeRoutes, "POST /api/ingredients/merges": new HttpError(409, "Those two changed; preview again.") },
      async (user) => {
        await user.click(screen.getByRole("button", { name: "Same as another ingredient…" }));
        await user.click(await screen.findByRole("button", { name: "cumin seed" }));
        await user.click(await screen.findByRole("radio", { name: /Cumin, in stock/ }));
        await user.click(screen.getByRole("button", { name: "Merge" }));
        return within(screen.getByRole("dialog")).findByRole("alert");
      },
    ],
    [
      "the unmerge question",
      mergeRoutes,
      (user) => user.click(screen.getByRole("button", { name: "Unmerge ground cumin" })),
    ],
  ])("draws with no old class, and no browser margins, with %s", async (_, routes, reach) => {
    mockBackend(routes);
    const { user } = renderApp("/ingredients/cumin");
    await screen.findByRole("region", { name: "Note" });
    await reach(user);

    const dialog = screen.getByRole("dialog");
    expect(oldClassesIn(dialog)).toEqual([]);
    expectNoBrowserMargins(dialog);
  });

  it.each([
    ["a list of matches", "", ["description", "modal-food", "modal-list", "modal-search"]],
    // No row to draw, and the line that says so.
    ["nothing that matches", "zzz", ["modal-list", "modal-note", "modal-search"]],
  ])("leaves the picker step to the other pickers' classes, with %s", async (_, query, classes) => {
    mockBackend(mergeRoutes);
    const { user } = renderApp("/ingredients/cumin");
    await user.click(await screen.findByRole("button", { name: "Same as another ingredient…" }));
    const dialog = await screen.findByRole("dialog", { name: "Same as another ingredient" });
    await within(dialog).findByRole("button", { name: "cumin seed" });
    if (query) {
      await user.type(within(dialog).getByRole("textbox", { name: "Find the ingredient" }), query);
      await within(dialog).findByText("No other ingredient matches that.");
    }

    // The picker moves with the product and food pickers, until Recipe detail.
    expect(oldClassesIn(dialog)).toEqual(classes);
  });
});

const everyCard: IngredientDetail = {
  ...cumin,
  ...rice,
  key: "cumin",
  name: "cumin",
  note: cumin.note,
  merged: cumin.merged,
  staple: cumin.staple,
  product: cumin.product,
  suggestions: [mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })],
};

describe("the Might be the same as card", () => {
  it("draws Merge and Not the same at the size of the other cards' actions", async () => {
    mockBackend({ "GET /api/ingredients/:key": everyCard });
    renderApp("/ingredients/cumin");

    const card = await screen.findByRole("region", { name: "Might be the same as" });
    for (const name of ["Merge", "Not the same"]) {
      expect(within(card).getByRole("button", { name })).not.toHaveClass("h-(--control-height-compact)");
    }
  });
});

describe("the fix cards", () => {
  const soy = ingredientDetail({
    key: "soy-sauce",
    name: "soy sauce",
    product: { status: "no_match", product: null },
    food: { status: "none", food: null },
    foods: [{ key: "soy-sauce", state: null, line_count: 1, status: "none", food: null }],
    problems: ["no_match", "no_food"],
  });

  it("keep the name's problem badges together, so a long name never leaves one alone on a line", async () => {
    mockBackend({
      "GET /api/ingredients/:key": soy,
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/alternatives": [],
      "GET /api/nutrition/foods": [],
    });
    renderApp("/ingredients/soy-sauce");

    const heading = await screen.findByRole("heading", { level: 1, name: "soy sauce" });
    const header = heading.closest("header")!;
    // The badge is the label's parent; what holds the badges is the one above.
    const group = (label: string) => within(header).getByText(label).parentElement!.parentElement!;
    expect(group("No Kroger product")).toBe(group("No nutrition food"));
    expect(group("No Kroger product")).not.toBe(heading.parentElement);
    expect(group("No Kroger product")).toHaveClass("flex", "flex-wrap");
  });

  it.each([
    ["Find a product", { problems: ["no_match"], foods: [] }],
    ["Pick a food", { problems: ["no_food"], product: null }],
  ] as const)("move Used in to the top of the side column, compact, while %s shows", async (card, change) => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...soy,
        ...change,
        lines: [ingredientLine({ ingredient_id: 1, recipe_title: "Fried rice", name: "soy sauce", quantity: 1, unit: "tsp", issue: "no_amount" })],
      },
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/alternatives": [],
      "GET /api/nutrition/foods": [],
    });
    renderApp("/ingredients/soy-sauce");

    const fix = await screen.findByRole("region", { name: card });
    const used = screen.getByRole("region", { name: "Used in" });
    const side = screen.getByRole("region", { name: "Note" }).parentElement!;
    expect(used.parentElement).toBe(side);
    expect(side.firstElementChild).toBe(used);
    expect(fix.parentElement).not.toBe(side);
    // The side column's small heading, each recipe 14px over its line at 12px.
    expect(within(used).getByRole("heading", { level: 2, name: "Used in 1 recipe" })).toHaveClass("text-base");
    expect(within(used).getByRole("link", { name: "Fried rice" })).toHaveClass("text-sm", "font-medium");
    expect(within(used).getByText("1 tsp soy sauce")).toHaveClass("text-xs", "text-muted-foreground");
    expect(within(used).getByText("no amount")).toBeInTheDocument();
    expect(within(used).getByRole("button", { name: "Edit line" })).toHaveClass("h-(--control-height-compact)");
  });

  it("leave Used in first in the main column, full size, when only a line needs fixing", async () => {
    mockBackend({
      "GET /api/ingredients/:key": {
        ...soy,
        problems: ["fix_line"],
        product: null,
        foods: [],
        lines: [ingredientLine({ ingredient_id: 1, recipe_title: "Fried rice", issue: "no_amount" })],
      },
    });
    renderApp("/ingredients/soy-sauce");

    const used = await screen.findByRole("region", { name: "Used in" });
    expect(used.parentElement).not.toBe(screen.getByRole("region", { name: "Note" }).parentElement);
    expect(within(used).getByRole("heading", { level: 2, name: "Used in 1 recipe" })).toHaveClass("text-xl");
    expect(within(used).getByRole("button", { name: "Edit line" })).not.toHaveClass("h-(--control-height-compact)");
  });

  it("set the sentence under the heading close, as the board does, rather than a card's gap below", async () => {
    mockBackend({
      "GET /api/ingredients/:key": soy,
      "GET /api/pricing/status": { enabled: true, store: null },
      "GET /api/pricing/alternatives": [],
      "GET /api/nutrition/foods": [],
    });
    renderApp("/ingredients/soy-sauce");

    for (const [card, sentence] of [
      ["Find a product", /has nothing called soy sauce/],
      ["Pick a food", /No USDA food is chosen for soy sauce/],
    ] as const) {
      const region = await screen.findByRole("region", { name: card });
      const heading = within(region).getByRole("heading", { level: 2, name: card });
      expect(await within(region).findByText(sentence)).toBe(heading.nextElementSibling);
    }
  });
});

describe("the ingredient page", () => {
  // The merge dialogs draw outside the main.
  it("renders no old class at all", async () => {
    mockBackend({ "GET /api/ingredients/:key": cumin });
    renderApp({ pathname: "/ingredients/cumin", state: merged });
    await screen.findByRole("region", { name: "Priced as" });

    expect(oldClassesIn(screen.getByRole("main"))).toEqual([]);
  });

  it("narrows its side column on a window just past a phone's, so the recipes keep the wider one", async () => {
    mockBackend({ "GET /api/ingredients/:key": cumin });
    renderApp("/ingredients/cumin");

    // The main column, then the grid that holds it beside the side column.
    const grid = (await screen.findByRole("region", { name: "Used in" })).parentElement!.parentElement!;
    expect(grid).toHaveClass("grid-cols-[minmax(0,1fr)_min(--spacing(90),40%)]");
  });

  it("leaves no browser margins on the page, with every card showing", async () => {
    mockBackend({ "GET /api/ingredients/:key": everyCard });
    renderApp({ pathname: "/ingredients/cumin", state: merged });
    await screen.findByRole("region", { name: "Might be the same as" });
    for (const name of ["Note", "Priced as", "Counted as", "Used in"]) {
      expect(screen.getByRole("region", { name })).toBeInTheDocument();
    }
    expect(screen.getByText(/Merged ground cumin into cumin/)).toBeInTheDocument();
    expect(screen.getByText(/Also called/)).toBeInTheDocument();

    expectNoBrowserMargins(screen.getByRole("main"));
  });
});
