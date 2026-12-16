import { describe, expect, it } from "vitest";

import type { IngredientProblem } from "./api";
import {
  byLookOrder,
  fixAction,
  lookCounts,
  matchesSearch,
  needsLook,
  problemLine,
  proposeDirection,
  recipeCount,
  summaryLine,
} from "./ingredients";
import { ingredientSummary, itemPrice, staple } from "./test/fixtures";

describe("recipeCount", () => {
  it("says no recipes for none, and counts the rest", () => {
    expect(recipeCount(0)).toBe("no recipes");
    expect(recipeCount(1)).toBe("1 recipe");
    expect(recipeCount(3)).toBe("3 recipes");
  });
});

describe("summaryLine", () => {
  it("says how many recipes, which product at what price, and whether it is counted", () => {
    const cumin = ingredientSummary({
      recipe_count: 3,
      product: { status: "picked", product: itemPrice({ description: "McCormick Ground Cumin", regular: 3.49 }) },
      food: { status: "default", food: null },
    });
    expect(summaryLine(cumin)).toBe("3 recipes\u00a0· McCormick Ground Cumin $3.49\u00a0· counted");
  });

  it("names the offer price when there is one", () => {
    const flour = ingredientSummary({
      product: { status: "auto", product: itemPrice({ description: "Flour", regular: 2.59, promo: 1.99 }) },
    });
    expect(summaryLine(flour)).toBe("1 recipe\u00a0· Flour $1.99\u00a0· counted");
  });

  it("says what is missing rather than leaving it out", () => {
    const fries = ingredientSummary({
      recipe_count: 0,
      product: { status: "no_match", product: null },
      food: { status: "none", food: null },
    });
    expect(summaryLine(fries)).toBe("no recipes\u00a0· no match\u00a0· no food chosen");
  });

  it("says a food is missing when any of its lines has none, whatever its own food", () => {
    // Rice counts by default, and "cooked rice" is a food of its own with none.
    const rice = ingredientSummary({ food: { status: "default", food: null }, problems: ["no_food"] });
    expect(summaryLine(rice)).toBe("1 recipe\u00a0· no food chosen");
  });

  it("says nothing about the store with pricing off", () => {
    expect(summaryLine(ingredientSummary({ product: null }))).toBe("1 recipe\u00a0· counted");
  });

  it("keeps a picked product's standing when its price could not be fetched", () => {
    expect(summaryLine(ingredientSummary({ product: { status: "picked", product: null } }))).toBe(
      "1 recipe\u00a0· product picked\u00a0· counted",
    );
  });
});

describe("matchesSearch", () => {
  it("matches the name and every name merged into it", () => {
    const cumin = ingredientSummary({ name: "cumin", also_called: ["ground cumin"] });
    expect(matchesSearch(cumin, "CUM")).toBe(true);
    expect(matchesSearch(cumin, "ground")).toBe(true);
    expect(matchesSearch(cumin, "paprika")).toBe(false);
    expect(matchesSearch(cumin, "  ")).toBe(true);
  });
});

describe("proposeDirection", () => {
  const cumin = ingredientSummary({ key: "cumin", name: "cumin", recipe_count: 1 });
  const ground = ingredientSummary({ key: "ground-cumin", name: "ground cumin", recipe_count: 3 });

  it("merges the more specific name into the more general one", () => {
    expect(proposeDirection(cumin, ground).map((i) => i.key)).toEqual(["ground-cumin", "cumin"]);
    expect(proposeDirection(ground, cumin).map((i) => i.key)).toEqual(["ground-cumin", "cumin"]);
  });

  it("prefers a staple as the one that survives", () => {
    const kept = staple("Ground Cumin", true, { key: "ground-cumin" });
    expect(proposeDirection(cumin, kept).map((i) => i.key)).toEqual(["cumin", "ground-cumin"]);
  });

  it("prefers the name with a hand-picked product next", () => {
    const picked = { ...ground, product: { status: "picked" as const, product: null } };
    expect(proposeDirection(cumin, picked).map((i) => i.key)).toEqual(["cumin", "ground-cumin"]);
  });
});

const look = (
  problems: IngredientProblem[],
  planned_recipes: string[],
  recipe_count: number,
  name = "olive oil",
) => ingredientSummary({ name, problems, planned_recipes, recipe_count });

describe("problemLine and fixAction", () => {
  const long = "Burger Bowls with House Sauce and Ranch Fries";
  it.each([
    [look(["no_food"], [long], 1), `No nutrition food, so ${long} has no calories`, "Pick a food"],
    [look(["no_food"], ["A", "B"], 4), "No nutrition food, so 2 of this week's meals have no calories", "Pick a food"],
    [look(["no_food"], [], 3), "No nutrition food, so 3 recipes have no calories", "Pick a food"],
    [look(["no_food"], [], 1), "No nutrition food, so 1 recipe has no calories", "Pick a food"],
    [look(["no_match"], [], 4), "Kroger has no product for it at this store", "Find a product"],
    [look(["no_match", "no_food"], [], 1), "No Kroger product and no nutrition food", "Fix both"],
    [look(["fix_line"], [], 2), "A recipe line needs fixing", "Fix the line"],
    [
      look(["merge", "no_match", "fix_line"], [], 2),
      "Kroger has no product for it at this store, and a recipe line needs fixing",
      "Find a product",
    ],
  ])("%#: says what is wrong and what to do", (item, line, action) => {
    expect(problemLine(item)).toBe(line);
    expect(fixAction(item)).toBe(action);
  });
});

describe("byLookOrder", () => {
  it("puts this week's first, then the most used, then by name", () => {
    const items = [
      look(["no_match"], [], 2, "thai basil"),
      look(["no_match"], ["Burgers"], 1, "burger seasoning"),
      look(["no_match"], [], 3, "dark soy"),
      look(["no_match"], [], 3, "Bay leaf"),
    ];
    expect(items.sort(byLookOrder).map((i) => i.name)).toEqual([
      "burger seasoning",
      "Bay leaf",
      "dark soy",
      "thai basil",
    ]);
  });
});

describe("lookCounts", () => {
  it("counts what needs a look, and each problem, leaving out a bare merge", () => {
    const items = [look(["no_match", "no_food"], [], 1), look(["no_food"], [], 1), look(["merge"], [], 1)];
    expect(items.filter(needsLook)).toHaveLength(2);
    expect(lookCounts(items)).toEqual({ all: 2, no_match: 1, no_food: 2, fix_line: 0 });
  });
});
