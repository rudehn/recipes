/**
 * An ingredient's page drawn in Tailwind and the design system, card by card.
 *
 * Each moved card renders no class the old stylesheet still draws, and sets
 * its own box on every paragraph and list, since preflight is off. The
 * page-wide allow-list is what the cards not yet moved still own; it shrinks
 * as each one moves.
 */

import { screen } from "@testing-library/react";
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

describe("the ingredient page", () => {
  // Shrinks to ["page-header"] in Task 8, once Nutrition, Used in and the dialogs have moved.
  it("renders no old class but the ones its unmoved cards still own", async () => {
    mockBackend({ "GET /api/ingredients/:key": cumin });
    renderApp({ pathname: "/ingredients/cumin", state: merged });
    await screen.findByRole("region", { name: "At your store" });

    expect(oldClassesIn(screen.getByRole("main"))).toEqual([
      // Nutrition's food rows.
      "fact",
      "fact-actions",
      "ingredient-facts",
      "ingredient-foods",
      // Used in's lines.
      "ingredient-lines",
      "line",
      // Nutrition's "No food chosen".
      "muted",
      // The page frame's own, until Phase 9.
      "page-header",
      // Used in's recipe titles.
      "recipe",
      // Nutrition's food description.
      "what",
    ]);
  });
});
