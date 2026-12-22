import { describe, expect, it } from "vitest";

import type { IngredientProblem, RecipeCost } from "./api";
import {
  cookPath,
  lookLine,
  namesLine,
  rangeLabel,
  nextWeekShop,
  sentSummary,
  staplesToBuy,
  tonightGroceries,
  tonightMeta,
  tonightsDinner,
  toBuyCount,
  weekNights,
} from "./home";
import {
  groceryItem,
  groceryList,
  ingredientSummary,
  sentInfo,
  sentItem,
  plannedMeal,
  recipeSummary,
} from "./test/fixtures";

// Friday, in the week of Monday 2026-12-14.
const TODAY = "2026-12-18";

const cost = (overrides: Partial<RecipeCost> = {}): RecipeCost => ({
  store: { location_id: "1", name: "Kroger", address: "", chain: "KROGER" },
  total: 7.44,
  per_serving: 1.24,
  priced: 8,
  total_lines: 8,
  lines: [],
  ...overrides,
});

const usage = (recipe_id: number, plan_date = TODAY) => ({
  recipe_id,
  recipe_title: "r",
  ingredient_id: 1,
  quantity: null,
  unit: null,
  plan_date,
  meal_key: "e1",
});

/** A list for the week of TODAY, as Home asks for it: from today to Sunday. */
const thisWeeksList = (overrides = {}) =>
  groceryList({ start: TODAY, end: "2026-12-20", ...overrides });

describe("tonightsDinner", () => {
  it("is the first dinner today, in the order given", () => {
    const first = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    const second = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    expect(tonightsDinner([second, first], TODAY)).toBe(second);
  });

  it("is null when today has only a lunch, or the dinner is another day", () => {
    const lunch = plannedMeal({ plan_date: TODAY, meal: "lunch" });
    const tomorrow = plannedMeal({ plan_date: "2026-12-19", meal: "dinner" });
    expect(tonightsDinner([lunch, tomorrow], TODAY)).toBeNull();
  });
});

describe("tonightGroceries", () => {
  it("names the to_buy items tonight's meal uses, and does not read the pantry", () => {
    const list = thisWeeksList({
      items: [
        groceryItem({ name: "rice", uses: [usage(1), usage(2)] }),
        groceryItem({ name: "kale", uses: [usage(2)] }),
        groceryItem({ name: "salt", uses: [usage(1)], status: "have" }),
      ],
      in_pantry: [groceryItem({ name: "oil", uses: [usage(1)] })],
    });
    expect(tonightGroceries(list, 1, TODAY)).toEqual({ names: ["rice"], sent: [] });
  });

  it("does not take a line for the same recipe on another night as tonight's", () => {
    const list = thisWeeksList({
      items: [groceryItem({ name: "rice", uses: [usage(1, "2026-12-19")] })],
    });
    expect(tonightGroceries(list, 1, TODAY)).toEqual({ names: [], sent: [] });
  });

  it("names the sent lines apart, by the day they were sent", () => {
    const sent = (name: string, sent_at: string, uncertain = false) =>
      sentItem({ name, uses: [usage(1)], sent: sentInfo({ sent_at, uncertain }) });
    const list = thisWeeksList({
      items: [
        sent("rice", "2026-12-13T17:00:00"),
        sent("kale", "2026-12-13T18:00:00"),
        sent("beans", "2026-12-17T10:00:00", true),
      ],
    });
    expect(tonightGroceries(list, 1, TODAY)?.sent).toEqual([
      { day: "2026-12-13", names: ["rice", "kale"], uncertain: false },
      { day: "2026-12-17", names: ["beans"], uncertain: true },
    ]);
  });

  it("is null for a list that does not cover today, so no other week's list says nothing is left", () => {
    const nextWeek = groceryList({ start: "2026-12-21", end: "2026-12-27", items: [] });
    expect(tonightGroceries(nextWeek, 1, TODAY)).toBeNull();
    const lastWeek = groceryList({ start: "2026-12-07", end: "2026-12-13", items: [] });
    expect(tonightGroceries(lastWeek, 1, TODAY)).toBeNull();
  });
});

describe("sentSummary", () => {
  it("counts the sent lines of both sections and says when the last went", () => {
    const list = thisWeeksList({
      items: [sentItem({ sent: sentInfo({ sent_at: "2026-12-13T17:00:00" }) }), groceryItem()],
      pantry_restock: [sentItem({ sent: sentInfo({ sent_at: "2026-12-16T09:00:00" }) })],
    });
    expect(sentSummary(list)).toEqual({ count: 2, at: "2026-12-16T09:00:00", uncertain: false });
  });

  it("is uncertain when any send was not answered", () => {
    const list = thisWeeksList({
      items: [sentItem(), sentItem({ sent: sentInfo({ uncertain: true }) })],
    });
    expect(sentSummary(list)?.uncertain).toBe(true);
  });

  it("is null when nothing was sent", () => {
    expect(sentSummary(thisWeeksList({ items: [groceryItem()] }))).toBeNull();
  });
});

describe("nextWeekShop", () => {
  const meal = { uses: [usage(1, "2026-12-22")] };

  it("counts what is to buy on the list, a staple that is out included", () => {
    const list = groceryList({
      items: [groceryItem(meal), groceryItem({ ...meal, status: "have" })],
      pantry_restock: [groceryItem({ from_pantry: true, amounts: [] })],
    });
    expect(nextWeekShop(list)).toEqual({ toBuy: 2 });
  });

  it("is null for a week with no meals, though staples are out", () => {
    const list = groceryList({
      pantry_restock: [groceryItem({ from_pantry: true, amounts: [] })],
    });
    expect(nextWeekShop(list)).toBeNull();
  });

  it("has meals when a line sent for them is all that is left", () => {
    const list = groceryList({ items: [sentItem(meal)] });
    expect(nextWeekShop(list)).toEqual({ toBuy: 0 });
  });
});

describe("toBuyCount", () => {
  it("counts to_buy items and restock lines", () => {
    const list = groceryList({
      items: [groceryItem(), groceryItem({ status: "have" }), groceryItem()],
      pantry_restock: [groceryItem(), groceryItem({ status: "have" })],
      in_pantry: [groceryItem()],
    });
    expect(toBuyCount(list)).toBe(3);
  });
});

describe("staplesToBuy", () => {
  const staple = (name: string, overrides = {}) =>
    groceryItem({ name, from_pantry: true, ...overrides });

  it("names the staples to buy from both sections, by name", () => {
    const list = groceryList({
      items: [staple("tortillas"), groceryItem({ name: "kale" }), staple("Butter")],
      pantry_restock: [staple("eggs"), staple("2% milk")],
    });
    expect(staplesToBuy(list)).toEqual(["2% milk", "Butter", "eggs", "tortillas"]);
  });

  it("leaves out one marked Have it, and one in stock", () => {
    const list = groceryList({
      items: [staple("rice", { status: "have" })],
      in_pantry: [staple("olive oil")],
      pantry_restock: [staple("eggs", { status: "have" })],
    });
    expect(staplesToBuy(list)).toEqual([]);
  });
});

describe("rangeLabel", () => {
  it("names the month once, and both when the range runs over one", () => {
    expect(rangeLabel("2026-12-14", "2026-12-20")).toBe("Dec 14 - 20");
    expect(rangeLabel("2026-12-28", "2027-01-03")).toBe("Dec 28 - Jan 3");
  });

  it("names a single day once", () => {
    expect(rangeLabel("2026-12-14", "2026-12-14")).toBe("Dec 14");
  });
});

describe("weekNights", () => {
  it("runs Monday to Sunday with each night's state, first dinner and the rest counted", () => {
    const a = plannedMeal({ plan_date: "2026-12-14", meal: "dinner" });
    const b = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    const c = plannedMeal({ plan_date: TODAY, meal: "dinner" });
    const lunch = plannedMeal({ plan_date: "2026-12-19", meal: "lunch" });
    const nights = weekNights([a, b, c, lunch], TODAY);
    expect(nights.map((n) => n.date)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(nights.map((n) => n.state)).toEqual([
      "past",
      "past",
      "past",
      "past",
      "tonight",
      "ahead",
      "ahead",
    ]);
    expect(nights[0]).toMatchObject({ dinner: a, more: 0 });
    expect(nights[4]).toMatchObject({ dinner: b, more: 1 });
    expect(nights[5]).toMatchObject({ dinner: null, more: 0 });
  });
});

describe("tonightMeta", () => {
  const meal = plannedMeal({
    servings: null,
    recipe: recipeSummary({ prep_minutes: 5, cook_minutes: 15, servings: 6 }),
  });

  it("joins time, servings and cost with coverage when partial", () => {
    expect(tonightMeta(meal, cost({ priced: 7 }))).toBe(
      "20 min · serves 6 · $1.24 a serving, 7 of 8 lines priced",
    );
  });

  it("drops the coverage when every line is priced", () => {
    expect(tonightMeta(meal, cost())).toBe("20 min · serves 6 · $1.24 a serving");
  });

  it("drops the cost when nothing is priced, never saying $0.00", () => {
    expect(tonightMeta(meal, cost({ priced: 0, per_serving: 0 }))).toBe("20 min · serves 6");
    expect(tonightMeta(meal, cost({ per_serving: null }))).toBe("20 min · serves 6");
    expect(tonightMeta(meal, null)).toBe("20 min · serves 6");
  });

  it("uses the planned servings over the recipe's", () => {
    expect(tonightMeta({ ...meal, servings: 2 }, null)).toBe("20 min · serves 2");
  });

  it("drops minutes when zero and servings when unknown", () => {
    const bare = plannedMeal({
      recipe: recipeSummary({ prep_minutes: null, cook_minutes: 0, servings: null }),
    });
    expect(tonightMeta(bare, cost())).toBe("$1.24 a serving");
    expect(tonightMeta(bare, null)).toBe("");
  });
});

describe("cookPath", () => {
  it("adds servings only when planned differs from the recipe's", () => {
    const recipe = recipeSummary({ servings: 4 });
    expect(cookPath(plannedMeal({ recipe, servings: null }))).toBe(`/recipes/${recipe.id}/cook`);
    expect(cookPath(plannedMeal({ recipe, servings: 4 }))).toBe(`/recipes/${recipe.id}/cook`);
    expect(cookPath(plannedMeal({ recipe, servings: 2 }))).toBe(
      `/recipes/${recipe.id}/cook?servings=2`,
    );
  });
});

describe("namesLine", () => {
  it("joins with a dot and says how many more", () => {
    expect(namesLine(["a", "b"], 3)).toBe("a · b");
    expect(namesLine(["a", "b", "c", "d", "e"], 3)).toBe("a · b · c and 2 more");
  });
});

describe("lookLine", () => {
  const bad = (name: string, problems: IngredientProblem[], planned = false) =>
    ingredientSummary({
      key: name,
      name,
      problems,
      planned_recipes: planned ? ["Burgers"] : [],
    });
  const many = (n: number) => Array.from({ length: n }, (_, i) => bad(`x${i}`, ["no_food"]));

  it("is null when none need a look, merges aside", () => {
    expect(lookLine([bad("a", ["merge"], true), bad("b", [])])).toBeNull();
  });

  it("says how many, when none are planned", () => {
    expect(lookLine(many(18))).toBe("18 ingredients need a look.");
  });

  it("names the planned ones with a shared reason", () => {
    const items = [
      ...many(16),
      bad("burger seasoning", ["no_food"], true),
      bad("ranch seasoning mix", ["no_food"], true),
    ];
    expect(lookLine(items)).toBe(
      "18 ingredients need a look. 2 are in this week's meals " +
        "(burger seasoning, ranch seasoning mix have no nutrition food).",
    );
  });

  it("reads right for one planned name", () => {
    expect(lookLine([...many(2), bad("burger seasoning", ["no_food"], true)])).toBe(
      "3 ingredients need a look. 1 is in this week's meals " +
        "(burger seasoning has no nutrition food).",
    );
  });

  it("has the other shared reasons", () => {
    expect(lookLine([bad("a", ["no_match"], true), bad("b", ["no_match"], true)])).toBe(
      "2 ingredients need a look. 2 are in this week's meals (a, b have no Kroger product).",
    );
    expect(lookLine([bad("a", ["fix_line"], true)])).toBe(
      "1 ingredient needs a look. 1 is in this week's meals (a has a recipe line to fix).",
    );
    expect(lookLine([bad("a", ["fix_line"], true), bad("b", ["fix_line"], true)])).toContain(
      "(a, b have a recipe line to fix)",
    );
  });

  it("ignores merge when finding the shared reason", () => {
    const items = [bad("a", ["no_food", "merge"], true), bad("b", ["no_food"], true)];
    expect(lookLine(items)).toContain("(a, b have no nutrition food)");
  });

  it("gives names alone for mixed reasons, or one ingredient with two problems", () => {
    expect(lookLine([bad("a", ["no_food"], true), bad("b", ["no_match"], true)])).toBe(
      "2 ingredients need a look. 2 are in this week's meals (a, b).",
    );
    expect(lookLine([bad("a", ["no_food", "no_match"], true), bad("b", ["no_food"], true)])).toBe(
      "2 ingredients need a look. 2 are in this week's meals (a, b).",
    );
  });

  it("names at most three, then says how many more, keeping a shared reason", () => {
    const five = ["a", "b", "c", "d", "e"].map((n) => bad(n, ["no_food"], true));
    expect(lookLine(five)).toBe(
      "5 ingredients need a look. 5 are in this week's meals " +
        "(a, b, c and 2 more have no nutrition food).",
    );
    const mixed = [...five.slice(0, 4), bad("e", ["no_match"], true)];
    expect(lookLine(mixed)).toContain("(a, b, c and 2 more).");
  });

  it("says the same two sentences when all that need a look are planned", () => {
    expect(lookLine([bad("a", ["no_food"], true)])).toBe(
      "1 ingredient needs a look. 1 is in this week's meals (a has no nutrition food).",
    );
  });

  it("does not count a planned ingredient with only a merge", () => {
    expect(lookLine([bad("a", ["no_food"]), bad("m", ["merge"], true)])).toBe(
      "1 ingredient needs a look.",
    );
  });
});
