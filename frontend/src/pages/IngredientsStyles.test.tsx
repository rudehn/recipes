/**
 * The Ingredients page drawn in Tailwind and the design system, view by view.
 *
 * Each moved view renders no class the old stylesheet still draws, past the
 * page frame's own header, and sets its own box on every paragraph and list,
 * since preflight is off. The page-wide allow-list is what the views not yet
 * moved still own; it shrinks as each one moves.
 */

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { IngredientSummary } from "../api";
import { HttpError, mockBackend, type Routes } from "../test/backend";
import { ingredientSummary, mergeSuggestion, staple } from "../test/fixtures";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";

/** The list as the server sends it: already in name order. */
const list = (...ingredients: IngredientSummary[]) => ({ ingredients, suggestions: [] });

describe("the Staples view", () => {
  const stocked = list(staple("rice", false), staple("salt"));

  it.each<[string, Routes, (user: ReturnType<typeof renderApp>["user"]) => Promise<unknown>]>([
    [
      "staples to restock and in stock",
      { "GET /api/ingredients": stocked },
      () => screen.findByRole("region", { name: "In stock" }),
    ],
    ["no staples", { "GET /api/ingredients": list() }, () => screen.findByRole("heading", { name: "No staples yet" })],
    [
      "a search that finds none",
      { "GET /api/ingredients": stocked },
      async (user) => {
        await user.type(await screen.findByRole("searchbox", { name: "Search ingredients" }), "zzz");
        return screen.findByText("No ingredients match “zzz”.");
      },
    ],
    [
      "a failed switch",
      {
        "GET /api/ingredients": stocked,
        "PUT /api/pantry/:id": new HttpError(502, "The server is having a moment."),
      },
      async (user) => {
        await user.click(await screen.findByRole("switch", { name: "salt in stock" }));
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

  it("closes each group's card at the card's own padding", async () => {
    mockBackend({ "GET /api/ingredients": list(staple("flour"), staple("rice"), staple("salt")) });
    renderApp("/ingredients");

    const rows = within(await screen.findByRole("region", { name: "In stock" })).getAllByRole("listitem");
    expect(rows.at(-1)).toHaveClass("last:pb-0");
    expect(rows[0]).toHaveClass("first:pt-0");
  });
});

describe("the Ingredients page", () => {
  const cumin = ingredientSummary({ key: "cumin", name: "cumin", note: "Toast it first.", problems: ["merge"] });
  const ground = ingredientSummary({ key: "ground-cumin", name: "ground cumin", problems: ["merge"] });
  const fries = ingredientSummary({
    key: "waffle-fries",
    name: "waffle fries",
    product: { status: "no_match", product: null },
    food: { status: "none", food: null },
    problems: ["no_match", "no_food", "fix_line"],
  });

  // The allow-list shrinks as each view moves: All and Needs a look keep
  // theirs until Tasks 4 and 5.
  it.each([
    // IngredientRow's (note-mark is its NoteBadge's).
    ["All", "/ingredients?view=all", ["ingredient-entry", "issue-tag", "meta", "name", "note-mark", "page-header", "tags"]],
    [
      // LookView's groups, IngredientRow's rows, SuggestionRow's row and answers.
      "Needs a look",
      "/ingredients?view=look",
      ["answers", "ingredient-entry", "ingredient-group", "issue-tag", "meta", "name", "page-header", "suggestion-row", "tags"],
    ],
  ])("renders no old class but the ones its unmoved parts still own, in %s", async (_, path, owned) => {
    mockBackend({
      "GET /api/ingredients": { ingredients: [cumin, staple("flour"), ground, fries], suggestions: [mergeSuggestion()] },
    });
    renderApp(path);
    await screen.findAllByRole("link", { name: /waffle fries/ });

    expect(oldClassesIn(screen.getByRole("main"))).toEqual(owned);
  });
});
