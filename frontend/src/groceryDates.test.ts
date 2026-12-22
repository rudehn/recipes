import { describe, expect, it } from "vitest";

import { groceryItem, groceryList } from "./test/fixtures";
import { sentItem } from "./test/fixtures";
import { listRange, openingWeek, weekRanges } from "./groceryDates";

// Wed 29 Jul 2026, so this week is Mon 27 Jul - Sun 2 Aug.
const WED = "2026-07-29";
const FRI = "2026-07-31";
const SUN = "2026-08-02";
const MON = "2026-07-27";

const meal = { recipe_id: 1, recipe_title: "Curry", ingredient_id: 1, quantity: 1, unit: null, plan_date: "2026-08-03", meal_key: "e1" };
const withMeals = (...items: Parameters<typeof groceryItem>[0][]) =>
  groceryList({ items: items.map((i) => groceryItem(i)) });

describe("listRange", () => {
  it("runs Monday to Sunday of a week that has not begun", () => {
    expect(listRange("2026-08-03", WED)).toEqual({ start: "2026-08-03", end: "2026-08-09" });
  });

  it("starts today when today is in the week", () => {
    expect(listRange("2026-07-27", WED)).toEqual({ start: WED, end: "2026-08-02" });
    expect(listRange("2026-07-27", MON)).toEqual({ start: MON, end: "2026-08-02" });
    expect(listRange("2026-07-27", SUN)).toEqual({ start: SUN, end: SUN });
  });
});

describe("weekRanges", () => {
  it("gives this week and next, each as listRange makes it", () => {
    expect(weekRanges(FRI)).toEqual({
      thisWeek: { start: FRI, end: SUN },
      nextWeek: { start: "2026-08-03", end: "2026-08-09" },
    });
  });
});

describe("openingWeek", () => {
  const empty = groceryList();
  const bare = withMeals({ uses: [] });
  const toBuy = withMeals({ uses: [meal] });
  const nextHasMeals = withMeals({ uses: [meal], status: "have" });

  it("opens this week on any day before Friday, whatever the lists say", () => {
    expect(openingWeek(WED, empty, nextHasMeals)).toEqual(weekRanges(WED).thisWeek);
  });

  it.each([[FRI], ["2026-08-01"], [SUN]])("opens next week on %s once this week is done and next has meals", (day) => {
    expect(openingWeek(day, bare, nextHasMeals)).toEqual(weekRanges(day).nextWeek);
    expect(openingWeek(day, withMeals({ uses: [meal], status: "sent" }), nextHasMeals)).toEqual(
      weekRanges(day).nextWeek,
    );
  });

  it("stays on this week while a line with uses is still to buy", () => {
    expect(openingWeek(FRI, toBuy, nextHasMeals)).toEqual(weekRanges(FRI).thisWeek);
  });

  it("stays on this week when next week has no meals, or its list is not there", () => {
    expect(openingWeek(FRI, bare, empty)).toEqual(weekRanges(FRI).thisWeek);
    expect(openingWeek(FRI, bare, null)).toEqual(weekRanges(FRI).thisWeek);
  });

  it("opens this week when this week's list failed to load", () => {
    expect(openingWeek(FRI, null, nextHasMeals)).toEqual(weekRanges(FRI).thisWeek);
  });

  it("counts a sent line as done", () => {
    expect(openingWeek(FRI, groceryList({ items: [sentItem({ uses: [meal] })] }), nextHasMeals)).toEqual(
      weekRanges(FRI).nextWeek,
    );
  });
});
