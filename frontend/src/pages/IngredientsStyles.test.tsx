/**
 * The Ingredients page drawn in Tailwind and the design system, part by part.
 *
 * Each part renders no class the old stylesheet still draws, past the page
 * frame's own header, and sets its own box on every paragraph and list,
 * since preflight is off. The allow-list is what is left, each owned
 * elsewhere: the page frame's header (until Phase 9) and, in All
 * ingredients, NoteBadge's mark, which other screens still draw.
 */

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, mockBackend, type Routes } from "../test/backend";
import { ingredientList, ingredientSummary, mergeSuggestion, recipeSummary, staple } from "../test/fixtures";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";

describe("the Staples card", () => {
  const stocked = ingredientList(staple("rice", false), staple("salt"));

  it.each<[string, Routes, (user: ReturnType<typeof renderApp>["user"]) => Promise<unknown>]>([
    [
      "staples out of stock and in stock",
      { "GET /api/ingredients": stocked },
      () => screen.findByRole("button", { name: "salt: mark out of stock" }),
    ],
    [
      "more in stock than it shows",
      { "GET /api/ingredients": ingredientList(...Array.from({ length: 11 }, (_, n) => staple(`spice ${n}`))) },
      () => screen.findByRole("button", { name: "Show all 11" }),
    ],
    ["no staples", { "GET /api/ingredients": ingredientList() }, () => screen.findByRole("heading", { name: "No staples yet" })],
    [
      "one just marked out of stock",
      { "GET /api/ingredients": stocked, "PUT /api/pantry/:id": () => new Promise(() => {}) },
      async (user) => {
        await user.click(await screen.findByRole("button", { name: "salt: mark out of stock" }));
        return screen.findByRole("button", { name: "Undo" });
      },
    ],
    [
      "a failed stock change",
      {
        "GET /api/ingredients": stocked,
        "PUT /api/pantry/:id": new HttpError(502, "The server is having a moment."),
      },
      async (user) => {
        await user.click(await screen.findByRole("button", { name: "salt: mark out of stock" }));
        return screen.findByRole("alert");
      },
    ],
  ])("draws with no old class, and no browser margins, with %s", async (_, routes, reach) => {
    mockBackend(routes);
    const { user } = renderApp("/ingredients");
    await reach(user);

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual(["page-header"]);
    expectNoBrowserMargins(main);
  });

  // Seen wrapping in a browser at a phone's width; jsdom lays nothing out, so the classes stand in.
  it("lets a long staple name wrap inside its row and its pill", async () => {
    const longName = "Supercalifragilisticexpialidocious" + "flour";
    mockBackend({ "GET /api/ingredients": ingredientList(staple(longName, false), staple(`${longName}s`)) });
    renderApp("/ingredients");

    expect(await screen.findByRole("link", { name: longName })).toHaveClass("min-w-0", "wrap-anywhere");
    expect(screen.getByRole("button", { name: `${longName}s: mark out of stock` })).toHaveClass(
      "whitespace-normal",
      "wrap-anywhere",
    );
  });

  it("closes the out of stock list at the card's own padding", async () => {
    mockBackend({
      "GET /api/ingredients": ingredientList(staple("flour", false), staple("rice", false), staple("salt", false)),
    });
    renderApp("/ingredients");

    const rows = within(await screen.findByRole("list", { name: /Out of stock/ })).getAllByRole("listitem");
    expect(rows.at(-1)).toHaveClass("last:pb-0");
    expect(rows[0]).toHaveClass("first:pt-0");
  });
});

describe("All ingredients and Results", () => {
  const cumin = ingredientSummary({
    key: "cumin",
    name: "cumin",
    note: "Toast it first.",
    product: { status: "no_match", product: null },
    problems: ["no_match", "merge"],
  });
  const all = ingredientList(cumin, ingredientSummary({ key: "rice", name: "rice" }), staple("salt"));

  it.each<[string, string[], (user: ReturnType<typeof renderApp>["user"]) => Promise<unknown>]>([
    [
      "three ingredients, one with a note and two problems",
      // The note's mark is NoteBadge's, which other screens still draw.
      ["note-mark", "page-header"],
      () => screen.findByRole("region", { name: "All ingredients" }),
    ],
    [
      "a search that finds one",
      ["page-header"],
      async (user) => {
        await user.type(await screen.findByRole("searchbox", { name: "Search ingredients" }), "rice");
        return screen.findByRole("region", { name: "Results" });
      },
    ],
    [
      "a search that finds none",
      ["page-header"],
      async (user) => {
        await user.type(await screen.findByRole("searchbox", { name: "Search ingredients" }), "zzz");
        return screen.findByText("No ingredients match “zzz”.");
      },
    ],
  ])("draws with no old class but the note's mark, and no browser margins, with %s", async (_, owned, reach) => {
    mockBackend({ "GET /api/ingredients": all });
    const { user } = renderApp("/ingredients?view=all");
    await reach(user);

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual(owned);
    expectNoBrowserMargins(main);
  });
});

describe("a row in All ingredients and Results", () => {
  it("reaches into the card's padding by its fill's inset at the list's two ends", async () => {
    const a = ingredientSummary({ key: "a", name: "a" });
    mockBackend({ "GET /api/ingredients": ingredientList(a, ingredientSummary({ key: "b", name: "b" })) });
    renderApp("/ingredients?view=all");

    const rows = within(await screen.findByRole("region", { name: "All ingredients" })).getAllByRole("listitem");
    // The link's -mx-2 px-2 py-2 fill sits 8px in from the card's sides; so
    // it does above the first row and below the last, with their text 16px in.
    expect(rows[0]).toHaveClass("first:-mt-2", "first:pt-0");
    expect(rows.at(-1)).toHaveClass("last:-mb-2", "last:pb-0");
  });

  it("lets a long ingredient name wrap inside its row", async () => {
    const longName = "Supercalifragilisticexpialidocious" + "flour";
    mockBackend({ "GET /api/ingredients": ingredientList(ingredientSummary({ key: "long", name: longName })) });
    renderApp("/ingredients?view=all");

    const card = await screen.findByRole("region", { name: "All ingredients" });
    const row = within(card).getByRole("link", { name: new RegExp(longName) });
    expect(within(row).getByText(longName).parentElement).toHaveClass("min-w-0", "wrap-anywhere");
    expect(within(row).getByText(/^1 recipe/)).toHaveClass("wrap-anywhere");
  });

  it("rings a focused row at its fill's edge, clear of the rules between rows", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(ingredientSummary({ key: "a", name: "a" })) });
    renderApp("/ingredients?view=all");

    // A row's py-1 is all the room past its fill; a ring set off by 2px
    // more than that drew over the rules above and below.
    const row = await screen.findByRole("link", { name: "a" });
    expect(row).toHaveClass("focus-visible:outline-offset-0");
    expect(row).not.toHaveClass("focus-visible:outline-offset-2");
  });
});

describe("Needs a look, by ingredient, and Might be the same", () => {
  const fries = ingredientSummary({
    key: "waffle-fries",
    name: "waffle fries",
    product: { status: "no_match", product: null },
    food: { status: "none", food: null },
    problems: ["no_match", "no_food", "fix_line"],
  });
  const cumin = ingredientSummary({ key: "cumin", name: "cumin", problems: ["merge"] });
  const ground = ingredientSummary({ key: "ground-cumin", name: "ground cumin", problems: ["merge"] });
  const looking = {
    ingredients: [cumin, ground, fries],
    suggestions: [mergeSuggestion(), mergeSuggestion({ from_key: "cumin-seed", from_name: "cumin seed" })],
  };

  it.each<[string, Routes, (user: ReturnType<typeof renderApp>["user"]) => Promise<unknown>]>([
    [
      "suggestions and a row with all three problems",
      { "GET /api/ingredients": looking },
      async () => {
        await screen.findByRole("region", { name: "Might be the same" });
        return screen.findByRole("link", { name: "Fix both for waffle fries" });
      },
    ],
    [
      "more rows than it shows, a filter on",
      { "GET /api/ingredients": ingredientList(...Array.from({ length: 7 }, (_, n) => ({ ...fries, key: `f${n}`, name: `fries ${n}` }))) },
      async (user) => {
        await user.click(await screen.findByRole("button", { name: "Line to fix 7" }));
        return screen.findByRole("button", { name: "Show 1 more" });
      },
    ],
    [
      "nothing to look at",
      { "GET /api/ingredients": ingredientList(ingredientSummary()) },
      () => screen.findByRole("heading", { name: "Nothing needs a look" }),
    ],
    [
      "a dismissal refused",
      {
        "GET /api/ingredients": looking,
        "POST /api/ingredients/suggestions/dismiss": new HttpError(502, "The server is having a moment."),
      },
      async (user) => {
        await user.click((await screen.findAllByRole("button", { name: "Not the same" }))[0]);
        return screen.findByRole("alert");
      },
    ],
  ])("draws with no old class, and no browser margins, with %s", async (_, routes, reach) => {
    mockBackend(routes);
    const { user } = renderApp("/ingredients");
    await reach(user);

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual(["page-header"]);
    expectNoBrowserMargins(main);
  });

  it("wraps the filters onto a second row inside their track, rather than over the line below", async () => {
    mockBackend({ "GET /api/ingredients": looking });
    renderApp("/ingredients");

    // The track is a control's height, so wrapped filters fell out of it.
    const filters = await screen.findByRole("group", { name: "Show" });
    expect(filters).toHaveClass("flex-wrap", "h-auto", "*:h-(--control-height-compact)");
    expect(filters).not.toHaveClass("h-(--control-height-compact)");
  });

  it("draws Merge, Not the same and a staple's In stock at the size of a row's fix, as the board does", async () => {
    mockBackend({ "GET /api/ingredients": { ...looking, ingredients: [...looking.ingredients, staple("rice", false)] } });
    renderApp("/ingredients");

    const fix = await screen.findByRole("link", { name: "Fix both for waffle fries" });
    expect(fix).not.toHaveClass("h-(--control-height-compact)");
    for (const control of [
      screen.getAllByRole("link", { name: "Merge" })[0],
      screen.getAllByRole("button", { name: "Not the same" })[0],
      screen.getByRole("button", { name: "rice: in stock" }),
    ]) {
      expect(control).not.toHaveClass("h-(--control-height-compact)");
    }
  });

  it("lines the Show buttons' chevrons up with the text above them", async () => {
    const many = Array.from({ length: 11 }, (_, n) => ({ ...fries, key: `f${n}`, name: `fries ${n}` }));
    mockBackend({
      "GET /api/ingredients": ingredientList(...many, ...Array.from({ length: 11 }, (_, n) => staple(`spice ${n}`))),
    });
    renderApp("/ingredients");

    // A ghost button's padding set its chevron in from the rows' text; its
    // fill still reaches past the text on hover, as a row's does.
    for (const name of ["Show 5 more", "Show all 11", "Show all 22 ingredients"]) {
      expect(await screen.findByRole("button", { name })).toHaveClass("-ms-2", "px-2");
    }
  });

  it("lays a row out by the room its card has, not by the window's", async () => {
    mockBackend({ "GET /api/ingredients": looking });
    renderApp("/ingredients");

    const fix = await screen.findByRole("link", { name: "Fix both for waffle fries" });
    const row = fix.closest("li")!;
    // Beside the staples, a window just past a phone's leaves the card a
    // phone's width, too narrow for the three columns the board draws.
    expect(row.closest(".\\@container")).not.toBeNull();
    expect(row).toHaveClass("grid-cols-1", "@md:grid-cols-[minmax(0,1fr)_auto]");
    expect(row).toHaveClass("@2xl:grid-cols-[minmax(0,1fr)_--spacing(50)_--spacing(35)]");
    expect(row).not.toHaveClass("phone:grid-cols-1");
    // Every part placed: the count and the fix name their rows, and a part
    // left to flow would take the first cell they leave, the count's.
    const [text, count] = [...row.children];
    expect(text).toHaveClass("@md:col-start-1", "@md:row-start-1");
    expect(count).toHaveClass("@md:col-start-1", "@md:row-start-2", "@2xl:col-start-2", "@2xl:row-start-1");
    expect(fix).toHaveClass("@md:col-start-2", "@2xl:col-start-3");
  });

  it("draws a row with a note with no old class but the note's mark, and no browser margins", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList({ ...fries, note: "Buy the crinkle cut." }) });
    renderApp("/ingredients");
    await screen.findByRole("link", { name: "Fix both for waffle fries" });

    const main = screen.getByRole("main");
    // The note's mark is NoteBadge's, which other screens still draw.
    expect(oldClassesIn(main)).toEqual(["note-mark", "page-header"]);
    expectNoBrowserMargins(main);
  });
});

describe("Needs a look, by recipe", () => {
  const fries = ingredientSummary({
    key: "waffle-fries",
    name: "waffle fries",
    product: { status: "no_match", product: null },
    problems: ["no_match"],
  });
  const entries = [
    {
      recipe: recipeSummary({ id: 7, title: "Weeknight chicken curry" }),
      issues: [
        { ingredient_id: 21, name: "paprica", issue: "no_match", affects: ["price"] },
        { ingredient_id: 22, name: "can black beans", issue: "unweighable", affects: ["nutrition"] },
      ],
      no_servings: false,
    },
    {
      recipe: recipeSummary({ id: 8, title: "Banana bread" }),
      issues: [{ ingredient_id: 31, name: "ripe bananas", issue: "amount_in_name", affects: ["price", "nutrition"] }],
      no_servings: true,
    },
  ];

  it.each<[string, Routes, (user: ReturnType<typeof renderApp>["user"]) => Promise<unknown>]>([
    [
      "two recipes",
      { "GET /api/ingredients": ingredientList(fries), "GET /api/recipes/attention": entries },
      () => screen.findByRole("article", { name: "Banana bread" }),
    ],
    [
      "none to look at",
      { "GET /api/ingredients": ingredientList(fries), "GET /api/recipes/attention": [] },
      () => screen.findByRole("heading", { name: "Nothing needs a look" }),
    ],
    [
      "a failed load",
      {
        "GET /api/ingredients": ingredientList(fries),
        "GET /api/recipes/attention": new HttpError(502, "The server is having a moment."),
      },
      () => screen.findByRole("alert"),
    ],
  ])("draws with no old class, and no browser margins, with %s", async (_, routes, reach) => {
    localStorage.setItem("ingredients-look-by", "recipe");
    mockBackend(routes);
    const { user } = renderApp("/ingredients");
    await reach(user);

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual(["page-header"]);
    expectNoBrowserMargins(main);
  });
});

describe("the Ingredients page", () => {
  it("narrows the staples' column on a window just past a phone's, so what needs a look keeps the wider one", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients");

    const grid = (await screen.findByRole("complementary")).parentElement!;
    expect(grid).toHaveClass("grid-cols-[minmax(0,1fr)_min(--spacing(80),40%)]");
  });

  it("takes a row of its own for the search on a phone", async () => {
    mockBackend({ "GET /api/ingredients": ingredientList(staple("rice")) });
    renderApp("/ingredients");
    await screen.findByRole("region", { name: "Staples" });

    expect(screen.getByRole("searchbox", { name: "Search ingredients" })).toHaveClass("phone:w-full");
  });


  const cumin = ingredientSummary({ key: "cumin", name: "cumin", note: "Toast it first.", problems: ["merge"] });
  const ground = ingredientSummary({ key: "ground-cumin", name: "ground cumin", problems: ["merge"] });
  const fries = ingredientSummary({
    key: "waffle-fries",
    name: "waffle fries",
    product: { status: "no_match", product: null },
    food: { status: "none", food: null },
    problems: ["no_match", "no_food", "fix_line"],
  });

  const curry = recipeSummary({ id: 7, title: "Weeknight chicken curry" });

  // What is left is owned elsewhere: the page frame's header (until Phase 9) and NoteBadge's mark.
  it.each([
    // The note's mark is NoteBadge's, which other screens still draw.
    ["All", "/ingredients?view=all", "ingredient", ["note-mark", "page-header"]],
    ["Needs a look, by ingredient", "/ingredients", "ingredient", ["page-header"]],
    ["Needs a look, by recipe", "/ingredients", "recipe", ["page-header"]],
  ])("renders no old class but the ones its unmoved parts still own, in %s", async (_, path, lookBy, owned) => {
    localStorage.setItem("ingredients-look-by", lookBy);
    mockBackend({
      "GET /api/ingredients": { ingredients: [cumin, staple("flour"), ground, fries], suggestions: [mergeSuggestion()] },
      "GET /api/recipes/attention": [
        {
          recipe: curry,
          issues: [{ ingredient_id: 21, name: "waffle fries", issue: "no_match", affects: ["price"] }],
          no_servings: false,
        },
      ],
    });
    renderApp(path);
    await screen.findAllByRole("link", { name: /waffle fries/ });

    expect(oldClassesIn(screen.getByRole("main"))).toEqual(owned);
  });
});
