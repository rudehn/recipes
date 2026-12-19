/**
 * The recipe page drawn in Tailwind and the design system, part by part.
 *
 * jsdom lays nothing out, so the classes that give the board's sizes stand in
 * for a browser's measurements here; the page was checked by eye in one too.
 */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RecipePhoto } from "../components/RecipeBits";
import { mockBackend } from "../test/backend";
import { recipe } from "../test/fixtures";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

const curry = recipe({ id: 1, title: "Weeknight chicken curry", image_filename: "curry.jpg" });

const NUTRITION = {
  servings: 4,
  per_serving: { kcal: 173.2, protein_g: 18.6, fat_g: 8.7, carbs_g: 5.4, sodium_mg: 650 },
  counted: 2,
  total_lines: 2,
  lines: [],
};

const COST = {
  store: { location_id: "1", name: "Kroger - Riverside", address: "", chain: "KROGER" },
  total: 8.4,
  per_serving: 2.1,
  priced: 1,
  total_lines: 3,
  lines: [],
};

/** The file's own width, as the browser reads it once the image has loaded. */
function filesAre(width: number) {
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(width);
}

describe("the recipe page", () => {
  it("draws the photo 4:3 beside the text", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const photo = await screen.findByRole("img", { name: curry.title });
    expect(photo).toHaveClass("aspect-4/3", "object-cover", "phone:aspect-video");
  });

  it("sets the title at the Recipes page's size once the header is wide", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const title = await screen.findByRole("heading", { level: 1, name: curry.title });
    expect(title).toHaveClass("text-2xl", "@wide-header:text-3xl");
    expect(title.closest("header")).toHaveClass("@container");
  });

  it("sets the actions and cards below the photo where the header is narrow", async () => {
    mockBackend({
      "GET /api/recipes/:id/nutrition": NUTRITION,
      "GET /api/recipes/:id": { ...curry, instructions: "Cook it." },
    });
    renderApp("/recipes/1");

    const title = await screen.findByRole("heading", { level: 1, name: curry.title });
    const hero = screen.getByRole("img", { name: curry.title }).parentElement!.parentElement!;
    // A grid of the photo and the title between the phone and the wide shape;
    // one row, the photo beside one column, once the header is wide.
    expect(hero).toHaveClass(
      "grid",
      "grid-cols-[--spacing(64)_minmax(0,1fr)]",
      "@wide-header:flex",
      "phone:flex",
    );
    const column = title.parentElement!.parentElement!;
    expect(column).toHaveClass("contents", "@wide-header:flex", "phone:flex");
    const actions = screen.getByRole("link", { name: "Start cooking" }).closest(".col-span-full");
    expect(actions?.parentElement).toBe(column);
    const cards = (await screen.findByText("Per serving")).closest(".col-span-full");
    expect(cards).toHaveClass("empty:hidden");
    expect(cards?.parentElement).toBe(column);
  });

  it("gives the title the full width beside no photo", async () => {
    mockBackend({ "GET /api/recipes/:id": { ...curry, image_filename: null } });
    renderApp("/recipes/1");

    const title = await screen.findByRole("heading", { level: 1, name: curry.title });
    expect(title.parentElement!.parentElement!.parentElement).toHaveClass("grid-cols-1");
  });

  it("drops the separator that a wrap would leave ending a line", async () => {
    mockBackend({
      "GET /api/recipes/:id": {
        ...curry,
        prep_minutes: 10,
        cook_minutes: 20,
        servings: 4,
        source_url: "https://example.com/curry",
        source_label: "example.com",
      },
    });
    renderApp("/recipes/1");

    const site = await screen.findByRole("link", { name: "example.com" });
    const line = site.closest("p")!;
    // Each part leads with its separator, in a box as wide as the space the
    // line is pulled out into and clipped at: a part that starts a line has
    // its separator cut off, so no line ends or starts on a lone dot.
    expect(line).toHaveClass("overflow-x-clip");
    const parts = line.firstElementChild!;
    expect(parts).toHaveClass("-ml-4");
    const items = Array.from(parts.children).filter((el) => el.tagName === "SPAN");
    expect(items.map((item) => item.textContent)).toEqual([
      "Prep 10 min",
      "·, cook 20 min",
      "·, serves 4",
      "·, from example.com",
    ]);
    for (const item of items) {
      expect(item).toHaveClass("inline-block");
      const separator = item.firstElementChild!;
      expect(separator).toHaveAttribute("aria-hidden", "true");
      expect(separator).toHaveClass("inline-block", "w-4", "text-center");
    }
  });

  it("sets the way back as tall as a control, in 16px type on a touch screen", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");
    await screen.findByRole("heading", { name: curry.title });

    const back = within(screen.getByRole("main")).getByRole("link", { name: "Recipes" });
    expect(back).toHaveClass("min-h-(--control-height-comfortable)", "pointer-coarse:text-base");
  });

  it("sizes the Add to plan chooser on a phone to the screen less the page's gutters", async () => {
    setViewportWidth(390);
    mockBackend({ "GET /api/recipes/:id": curry });
    const { user } = renderApp("/recipes/1");

    await user.click(await screen.findByRole("button", { name: "Add to plan" }));
    const chooser = await screen.findByRole("dialog", { name: "Add to plan" });
    expect(chooser).toHaveClass(
      "phone:w-[calc(100vw-var(--legacy-page-gutter-left)-var(--legacy-page-gutter-right))]",
    );
  });

  it("runs the chooser's day and meal across its full width, edge in line with edge", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    const { user } = renderApp("/recipes/1");

    await user.click(await screen.findByRole("button", { name: "Add to plan" }));
    const chooser = await screen.findByRole("dialog", { name: "Add to plan" });
    const day = within(chooser).getByRole("combobox", { name: "Day" }).closest("[class*=max-w]");
    const meal = within(chooser).getByRole("group", { name: "Meal" }).parentElement;
    expect(day).toHaveClass("max-w-none");
    expect(meal).toHaveClass("max-w-none");
    expect(within(chooser).getByRole("group", { name: "Meal" })).toHaveClass("w-full");
  });

  it("draws no photo and no placeholder for a recipe without one", async () => {
    mockBackend({ "GET /api/recipes/:id": { ...curry, image_filename: null } });
    renderApp("/recipes/1");

    await screen.findByRole("heading", { name: curry.title });
    const main = screen.getByRole("main");
    expect(main.querySelector("img")).toBeNull();
    expect(main.textContent).not.toContain("🍽️");
  });

  it("caps the phone's full-bleed photo at its file's width", async () => {
    // A small photo stretched to a phone's width is a blur; centred at its own
    // width it is a sharp one.
    setViewportWidth(390);
    filesAre(320);
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const photo = await screen.findByRole("img", { name: curry.title });
    fireEvent.load(photo);

    expect(photo.style.maxWidth).toBe("320px");
    expect(photo).toHaveClass("phone:mx-auto");
  });

  it("caps the photo beside the text at its file's width too, at the column's start", async () => {
    // The column is 320px wide; a 240px file drawn at 320 is a blur.
    filesAre(240);
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const photo = await screen.findByRole("img", { name: curry.title });
    fireEvent.load(photo);

    expect(photo.style.maxWidth).toBe("240px");
    expect(photo).toHaveClass("mx-0");
    expect(photo).not.toHaveClass("mx-auto");
  });

  it("sets the summary cards in two equal columns", async () => {
    mockBackend({
      "GET /api/recipes/:id/cost": COST,
      "GET /api/recipes/:id/nutrition": NUTRITION,
      "GET /api/recipes/:id": curry,
    });
    renderApp("/recipes/1");

    const card = (await screen.findByText("Per serving")).parentElement!;
    expect(card.parentElement).toHaveClass("grid", "grid-cols-2");
    expect(screen.getByText("Cost at Kroger - Riverside").parentElement!.parentElement).toBe(
      card.parentElement,
    );
  });

  it("keeps a lone summary card at half the width", async () => {
    mockBackend({ "GET /api/recipes/:id/nutrition": NUTRITION, "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const card = (await screen.findByText("Per serving")).parentElement!;
    expect(card.parentElement).toHaveClass("grid", "grid-cols-2");
  });
});

describe("the ingredients and steps", () => {
  const curry2 = {
    ...curry,
    tags: ["quick"],
    ingredients: [
      { id: 10, name: "chicken thighs", quantity: 2, unit: "lb" },
      { id: 12, name: "salt", quantity: null, unit: null },
    ],
  };

  it("sets them side by side from lg, in equal columns", async () => {
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1");

    const ingredients = await screen.findByRole("heading", { name: "Ingredients" });
    const steps = screen.getByRole("heading", { name: "Steps" });
    const columns = ingredients.closest("section")!.parentElement!;
    expect(columns).toBe(steps.closest("section")!.parentElement);
    expect(columns).toHaveClass("grid", "lg:grid-cols-2");
  });

  it("lines every amount up in one column that never wraps", async () => {
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1");

    const amount = await screen.findByText("2 lb");
    expect(amount).toHaveClass("whitespace-nowrap", "font-semibold");
    expect(amount.closest("li")).toHaveClass("grid-cols-subgrid");
    expect(screen.getByText("-")).toHaveClass("text-muted-foreground");
  });

  it("tints the marked row, and stops it clear of the header and the tab bar", async () => {
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1?ingredient=10");

    const row = (await screen.findByText("chicken thighs")).closest("li")!;
    expect(row).toHaveClass("bg-accent", "scroll-mt-(--legacy-topbar-clearance)");
    expect(row).toHaveClass(
      "phone:scroll-mb-[calc(var(--legacy-tabbar)+env(safe-area-inset-bottom))]",
    );
  });

  it("numbers each step in a tinted circle", async () => {
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1");

    await screen.findByRole("heading", { name: "Steps" });
    const steps = screen.getByRole("list", { name: "Steps" });
    expect(within(steps).getByText("1")).toHaveClass("rounded-full", "bg-accent");
  });

  it("draws a tag as an outline pill as tall as a touch target", async () => {
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1");

    const tag = await screen.findByRole("link", { name: "quick" });
    expect(tag).toHaveClass("h-(--control-height-comfortable)", "rounded-full");
  });

  it("puts a line's cost under its name on a phone, small, in two columns", async () => {
    setViewportWidth(390);
    mockBackend({
      "GET /api/recipes/:id/cost": {
        ...COST,
        lines: [
          { ingredient_id: 10, name: "chicken thighs", key: "chicken-thigh", cost: 8.4, whole_package: false, product: null },
        ],
      },
      "GET /api/recipes/:id": curry2,
    });
    renderApp("/recipes/1");

    const cost = await screen.findByRole("button", { name: /^chicken thighs: \$8\.40/ });
    const name = screen.getByText("chicken thighs");
    const cell = cost.parentElement!.parentElement!;
    // In the name's own column, under the line the name is on.
    expect(cell).toContainElement(name);
    expect(cell).toHaveClass("flex-col");
    expect(cost.parentElement).toHaveClass("text-xs");
    expect(cost).toHaveClass("pointer-coarse:text-base");
    expect(screen.getByRole("list", { name: "Ingredients" })).toHaveClass(
      "grid-cols-[max-content_minmax(0,1fr)]",
    );
  });

  it("keeps a phone's cost target off the name line above it, a fingertip tall", async () => {
    // Under a short name, a reach above the cost would cover the name's note
    // mark, and a tap on the mark would open the products instead. So on a
    // phone the reach is all below: the 24px line and 20px under it.
    setViewportWidth(390);
    mockBackend({
      "GET /api/recipes/:id/cost": {
        ...COST,
        lines: [
          { ingredient_id: 10, name: "chicken thighs", key: "chicken-thigh", cost: 8.4, whole_package: false, product: null },
          { ingredient_id: 11, name: "coconut milk", key: "coconut-milk", cost: null, whole_package: false, product: null },
        ],
      },
      "GET /api/recipes/:id": {
        ...curry2,
        ingredients: [...curry2.ingredients, { id: 11, name: "coconut milk", quantity: 1, unit: "can" }],
      },
    });
    renderApp("/recipes/1");

    const priced = await screen.findByRole("button", { name: /^chicken thighs: \$8\.40/ });
    const unpriced = screen.getByRole("button", { name: "coconut milk: not priced. Choose a product" });
    for (const cost of [priced, unpriced]) {
      expect(cost).toHaveClass("after:-inset-3", "phone:after:top-0", "phone:after:-bottom-5");
    }
  });

  it("sets a line's cost in a column of its own, right-aligned, on a wider screen", async () => {
    mockBackend({
      "GET /api/recipes/:id/cost": {
        ...COST,
        lines: [
          { ingredient_id: 10, name: "chicken thighs", key: "chicken-thigh", cost: 8.4, whole_package: false, product: null },
        ],
      },
      "GET /api/recipes/:id": curry2,
    });
    renderApp("/recipes/1");

    const cost = await screen.findByRole("button", { name: /^chicken thighs: \$8\.40/ });
    expect(cost.parentElement!.parentElement).toBe(screen.getByText("chicken thighs").closest("li"));
    expect(cost.parentElement).toHaveClass("text-right");
    expect(screen.getByRole("list", { name: "Ingredients" })).toHaveClass(
      "grid-cols-[max-content_minmax(0,1fr)_auto]",
    );
  });

  it("gives the names the cost column's room without pricing", async () => {
    // No cost at all: an empty column would still hold its gap.
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1");

    const list = await screen.findByRole("list", { name: "Ingredients" });
    expect(list).toHaveClass("grid-cols-[max-content_minmax(0,1fr)]");
    expect(list).not.toHaveClass("grid-cols-[max-content_minmax(0,1fr)_auto]");
    expect(within(list).getAllByRole("listitem")[0].children).toHaveLength(2);
  });

  it("runs the cards edge to edge on a phone", async () => {
    setViewportWidth(390);
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1");

    const card = (await screen.findByRole("heading", { name: "Ingredients" })).closest("section");
    expect(card).toHaveClass("phone:rounded-none", "phone:border-x-0");
    // The page's own gutters given back and kept inside, inset and all.
    expect(card).toHaveClass(
      "phone:-ml-(--legacy-page-gutter-left)",
      "phone:-mr-(--legacy-page-gutter-right)",
      "phone:pl-(--legacy-page-gutter-left)",
      "phone:pr-(--legacy-page-gutter-right)",
    );
  });

  it("runs the photo edge to edge on a phone, by the page's own gutters", async () => {
    setViewportWidth(390);
    mockBackend({ "GET /api/recipes/:id": curry2 });
    renderApp("/recipes/1");

    const photo = await screen.findByRole("img", { name: curry.title });
    expect(photo.parentElement).toHaveClass(
      "phone:-ml-(--legacy-page-gutter-left)",
      "phone:-mr-(--legacy-page-gutter-right)",
    );
  });
});

describe("a description", () => {
  it("keeps the line breaks written inside a paragraph", async () => {
    mockBackend({
      "GET /api/recipes/:id": { ...curry, description: "Fast and warming.\nServe hot." },
    });
    renderApp("/recipes/1");

    const paragraph = await screen.findByText(/^Fast and warming\./);
    expect(paragraph).toHaveClass("m-0", "whitespace-pre-line");
  });

  it("sets the description at a readable measure", async () => {
    mockBackend({ "GET /api/recipes/:id": { ...curry, description: "Fast and warming." } });
    renderApp("/recipes/1");

    const paragraph = await screen.findByText("Fast and warming.");
    expect(paragraph.parentElement).toHaveClass("max-w-prose");
  });
});

describe("RecipePhoto", () => {
  it("caps itself at the file's width once loaded, with capToFile", () => {
    filesAre(640);
    render(<RecipePhoto recipe={curry} capToFile />);

    const photo = screen.getByRole("img");
    expect(photo.style.maxWidth).toBe("");
    fireEvent.load(photo);

    expect(photo.style.maxWidth).toBe("640px");
  });

  it("caps itself at the file's height too, for a box taller than the file", () => {
    filesAre(320);
    vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(240);
    render(<RecipePhoto recipe={curry} capToFile />);

    const photo = screen.getByRole("img");
    fireEvent.load(photo);

    expect(photo.style.maxHeight).toBe("240px");
  });

  it("fills its box as before without it", () => {
    filesAre(640);
    render(<RecipePhoto recipe={curry} />);

    const photo = screen.getByRole("img");
    fireEvent.load(photo);

    expect(photo.style.maxWidth).toBe("");
  });
});
