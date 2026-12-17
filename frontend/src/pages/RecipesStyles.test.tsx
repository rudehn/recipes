/**
 * The Recipes page drawn in Tailwind and the design system, part by part.
 *
 * Each state renders no class the old stylesheet still draws, and sets its
 * own box on every paragraph and list, since preflight is off. jsdom lays
 * nothing out, so the classes that give the board's sizes stand in for a
 * browser's measurements here; the page was checked by eye in one too.
 */

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, mockBackend, type RouteHandler } from "../test/backend";
import { page, recipe, recipeSummary, tagCount } from "../test/fixtures";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";

const curry = recipeSummary({
  id: 1,
  title: "Weeknight chicken curry",
  serving_cost: { per_serving: 1.24, priced: 7, total_lines: 8 },
});
const bread = recipeSummary({ id: 2, title: "Banana bread", image_filename: "bread.jpg" });

const FACETS = { tags: [tagCount("dinner", 4)], on_sale: 2, ingredients: [] };

function backend(recipes: RouteHandler | object) {
  return mockBackend({
    "GET /api/recipes/facets": FACETS,
    "GET /api/recipes": recipes,
    "GET /api/recipes/suggest": { ingredients: [], tags: [], recipes: [] },
    "GET /api/recipes/searches": [],
  });
}

describe("the Recipes page", () => {
  it.each<[string, RouteHandler | object, () => Promise<unknown>]>([
    ["cards", page([curry, bread], { total: 30 }), () => screen.findByText("Showing 2 of 30")],
    ["an empty box", page([]), () => screen.findByRole("heading", { name: "Your recipe box is empty" })],
    [
      "no matches",
      (req: { searchParams: URLSearchParams }) =>
        req.searchParams.get("meal") ? page([]) : page([curry]),
      () => screen.findByRole("button", { name: "Any meal" }),
    ],
    [
      "a failed load",
      new HttpError(500, "Database is down"),
      () => screen.findByRole("heading", { name: /Couldn't load/ }),
    ],
  ])("draws %s with no old class and no browser margins", async (name, recipes, reach) => {
    backend(recipes);
    renderApp(name === "no matches" ? "/recipes?meal=snack" : "/recipes");
    await reach();

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual([]);
    expectNoBrowserMargins(main);
  });

  it("lays the cards out in columns at least 240px wide, 20px apart", async () => {
    backend(page([curry, bread]));
    renderApp("/recipes");

    const cards = await screen.findByRole("list", { name: "Recipes" });
    expect(cards).toHaveClass(
      "grid",
      "grid-cols-[repeat(auto-fill,minmax(--spacing(60),1fr))]",
      "gap-5",
      "phone:grid-cols-1",
    );
  });

  it("clamps a card's title to three lines, at 16px semibold", async () => {
    backend(page([curry]));
    renderApp("/recipes");

    const title = await screen.findByRole("heading", { name: curry.title });
    expect(title).toHaveClass("line-clamp-3", "text-base", "font-semibold");
  });

  it("keeps a card's lines from leaving one word alone on the last line", async () => {
    backend(page([curry]));
    renderApp("/recipes");

    const line = await screen.findByText("$1.24 a serving, 7 of 8 priced");
    expect(line).toHaveClass("text-pretty");
    expect(screen.getByRole("heading", { name: curry.title })).toHaveClass("text-pretty");
  });

  it("crops a card's photo to 160px, and to a 104px column on a phone", async () => {
    backend(page([bread]));
    renderApp("/recipes");

    const photo = await screen.findByRole("img", { name: "Banana bread" });
    expect(photo).toHaveClass("object-cover");
    expect(photo.parentElement).toHaveClass("h-40", "phone:w-26");
  });

  it("stretches the title's link over the whole card", async () => {
    backend(page([curry]));
    renderApp("/recipes");

    const link = await screen.findByRole("link", { name: curry.title });
    expect(link).toHaveClass("after:absolute", "after:inset-0");
    expect(link.closest("article")).toHaveClass("relative");
  });

  it("draws the filters as 44px pills", async () => {
    backend(page([curry]));
    renderApp("/recipes");

    const filters = await screen.findByRole("group", { name: "Filters" });
    await within(filters).findByRole("button", { name: "On sale today" });
    for (const pill of within(filters).getAllByRole("button")) {
      expect(pill).toHaveClass("h-11", "rounded-full");
    }
  });

  it("lets a long way out of No matches wrap on a phone rather than run off it", async () => {
    mockBackend({
      "GET /api/recipes/facets": FACETS,
      "GET /api/recipes": (req: { searchParams: URLSearchParams }) =>
        req.searchParams.getAll("tag").length > 1 ? page([]) : page([curry]),
      "GET /api/recipes/suggest": { ingredients: [], tags: [], recipes: [] },
      "GET /api/recipes/searches": [],
    });
    renderApp("/recipes?tag=dinner&tag=a-very-long-tag-name-that-goes-on-and-on-past-the-edge");

    const way = await screen.findByRole("button", { name: /^Remove “dinner” to see 1/ });
    expect(way).toHaveClass("h-auto", "whitespace-normal", "wrap-anywhere");
  });

  it("mutes a tag nothing would be left for, unless it is chosen", async () => {
    mockBackend({
      "GET /api/recipes/facets": { ...FACETS, tags: [tagCount("dinner", 4), tagCount("baking", 0)] },
      "GET /api/recipes": page([curry]),
      "GET /api/recipes/suggest": { ingredients: [], tags: [], recipes: [] },
      "GET /api/recipes/searches": [],
    });
    const { user } = renderApp("/recipes");

    await user.click(await screen.findByRole("button", { name: "Tags" }));
    const tags = await screen.findByRole("dialog", { name: "Tags" });
    expect(within(tags).getByRole("checkbox", { name: "baking" }).closest("label")).toHaveClass(
      "text-muted-foreground",
    );
    expect(within(tags).getByRole("checkbox", { name: "dinner" }).closest("label")).not.toHaveClass(
      "text-muted-foreground",
    );
  });

  it("draws the Add recipe menu at the board's width, with semibold titles", async () => {
    backend(page([curry]));
    const { user } = renderApp("/recipes");

    await user.click(await screen.findByRole("button", { name: "Add recipe" }));
    const menu = await screen.findByRole("menu");
    expect(menu).toHaveClass("w-70");
    expect(within(menu).getByText("Paste a link")).toHaveClass("font-semibold");
    // The board's rows: 12px in from the edge, 12px to the text, 56px tall.
    expect(within(menu).getByRole("menuitem", { name: /^Paste a link/ })).toHaveClass("px-3", "gap-3", "py-2.5");
  });

  it("leads the search box with a magnifier", async () => {
    backend(page([curry]));
    renderApp("/recipes");

    const box = await screen.findByRole("combobox", { name: "Search recipes" });
    const field = box.closest("[role=group]") as HTMLElement;
    const glass = field.querySelector("svg.lucide-search");
    expect(glass).not.toBeNull();
    expect(glass!.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows a failed Add to this week on its card, and leaves a success to be heard", async () => {
    mockBackend({
      "GET /api/recipes/facets": FACETS,
      "GET /api/recipes": page([curry, bread]),
      "GET /api/recipes/suggest": { ingredients: [], tags: [], recipes: [] },
      "GET /api/recipes/searches": [],
      "GET /api/meal-plan": [],
      "GET /api/meal-plan/picks": [],
      "POST /api/meal-plan/picks": (req: { body: unknown }) =>
        (req.body as { recipe_id: number }).recipe_id === 1
          ? new HttpError(500, "Down")
          : { id: 9, week_start: "2026-07-27", recipe: bread, suggested: false },
    });
    const { user } = renderApp("/recipes");

    await user.click(await screen.findByRole("button", { name: `Add ${bread.title} to this week` }));
    const status = screen.getByRole("status", { name: "" });
    await within(status).findByText(`Added ${bread.title} to this week.`);
    expect(within(status).getByText(`Added ${bread.title} to this week.`)).toHaveClass("sr-only");

    await user.click(screen.getByRole("button", { name: `Add ${curry.title} to this week` }));
    await within(status).findByText(/^Couldn't change/);
    const failure = within(screen.getByRole("heading", { name: curry.title }).closest("article")!).getByText(
      "Couldn't change this week. Try again.",
    );
    expect(failure.closest(".sr-only")).toBeNull();
    expect(failure).toHaveClass("text-destructive-text");
  });

  // RecipePhoto moved to Tailwind with the cards; the recipe's own page sizes it as it did.
  it("keeps a recipe's own photo at 4:3, and 16:9 on a phone", async () => {
    mockBackend({ "GET /api/recipes/:id": recipe({ id: 3, title: "Bulgogi", image_filename: "b.jpg" }) });
    renderApp("/recipes/3");

    const photo = await screen.findByRole("img", { name: "Bulgogi" });
    expect(photo).toHaveClass("aspect-4/3", "object-cover", "rounded-xl", "phone:aspect-video");
  });
});
