/**
 * An ingredient's page drawn in Tailwind and the design system, card by card.
 *
 * Each moved card renders no class the old stylesheet still draws, and sets
 * its own box on every paragraph and list, since preflight is off. The
 * page-wide allow-list is what the cards not yet moved still own; it shrinks
 * as each one moves.
 */

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { IngredientDetail } from "../api";
import { HttpError, mockBackend, type Routes } from "../test/backend";
import { ingredientDetail, ingredientLine, itemPrice } from "../test/fixtures";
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
      () => screen.findByRole("region", { name: "At your store" }),
    ],
    [
      "no staple, pricing off",
      { "GET /api/ingredients/:key": { ...cumin, staple: null, product: null, note: null, merged: [] } },
      "/ingredients/cumin",
      () => screen.findByRole("button", { name: "Keep stocked" }),
    ],
    [
      "a product not priced",
      { "GET /api/ingredients/:key": { ...cumin, product: { status: "not_priced", product: null } } },
      "/ingredients/cumin",
      () => screen.findByText("Not priced, by your choice"),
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
        await user.click(screen.getByRole("switch", { name: "In stock" }));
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
        await user.click(await screen.findByRole("button", { name: "Stop keeping stocked" }));
        return screen.findByRole("alert");
      },
    ],
  ])("draws the Note, Pantry and store cards with no old class, and no browser margins, with %s", async (_, routes, route, reach) => {
    mockBackend(routes);
    const { user } = renderApp(route);
    await reach(user);

    // The note is on every ingredient's page, so the loop below always checks something.
    expect(screen.getByRole("region", { name: "Note" })).toBeInTheDocument();
    for (const name of ["Note", "Pantry", "At your store"]) {
      const card = screen.queryByRole("region", { name });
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

/** The Nutrition and Used in cards, which every ingredient's page has. */
function nutritionAndUsedIn() {
  const cards = ["Nutrition", "Used in"].map((name) => screen.getByRole("region", { name }));
  expect(cards).toHaveLength(2);
  return cards;
}

describe("the Nutrition and Used in cards", () => {
  it.each<[string, IngredientDetail, (user: User) => Promise<unknown>]>([
    ["one food", cumin, async () => {}],
    ["a food and a cooked food, one picked and one unused, and lines with and without issues", rice, async () => {}],
    [
      "a fixer open with the website's line and a refused quantity",
      rice,
      async (user) => {
        await user.click(screen.getAllByRole("button", { name: "Fix" })[1]);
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
    await user.click(await screen.findByRole("button", { name: "Read all 2 lines again" }));

    const dialog = await screen.findByRole("dialog", { name: "Read the lines again" });
    expect(within(dialog).getByText("unchanged")).toBeInTheDocument();
    expect(oldClassesIn(dialog)).toEqual([]);
    expectNoBrowserMargins(dialog);
  });
});

describe("the ingredient page", () => {
  // Every card has moved; the merge dialogs Task 8 moves draw outside the main.
  it("renders no old class but the page frame's own", async () => {
    mockBackend({ "GET /api/ingredients/:key": cumin });
    renderApp({ pathname: "/ingredients/cumin", state: merged });
    await screen.findByRole("region", { name: "At your store" });

    expect(oldClassesIn(screen.getByRole("main"))).toEqual([
      // The page frame's own, until Phase 9.
      "page-header",
    ]);
  });
});
