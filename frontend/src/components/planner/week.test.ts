import { describe, expect, it } from "vitest";

import { plannedMeal, recipeSummary } from "../../test/fixtures";
import {
  foldedLine,
  openNights,
  otherMealsLine,
  pairNights,
  replacePick,
  storeView,
  storedView,
  waitingPicks,
} from "./week";

const DAYS = [
  "2026-07-27",
  "2026-07-28",
  "2026-07-29",
  "2026-07-30",
  "2026-07-31",
  "2026-08-01",
  "2026-08-02",
];
const TODAY = "2026-07-29";
const pick = (id: number, suggested = true) => ({
  id,
  week_start: DAYS[0],
  recipe: recipeSummary({ id, title: `Recipe ${id}` }),
  suggested,
});

describe("openNights", () => {
  it("are the days from today on with no dinner, whatever else is planned on them", () => {
    const meals = [
      plannedMeal({ plan_date: "2026-07-30" }),
      plannedMeal({ plan_date: "2026-07-31", meal: "lunch" }),
      plannedMeal({ plan_date: "2026-08-01" }),
      plannedMeal({ plan_date: "2026-08-01" }),
    ];
    expect(openNights(DAYS, meals, TODAY)).toEqual(["2026-07-29", "2026-07-31", "2026-08-02"]);
  });

  it("are none in a week that is over", () => {
    expect(openNights(DAYS, [], "2026-08-03")).toEqual([]);
  });
});

describe("waitingPicks", () => {
  it("are the suggestions on no day of the week, in any meal", () => {
    const meals = [plannedMeal({ meal: "lunch", recipe: recipeSummary({ id: 2 }) })];
    expect(waitingPicks([pick(1), pick(2), pick(3, false), pick(4)], meals).map((p) => p.id)).toEqual(
      [1, 4],
    );
  });
});

describe("pairNights", () => {
  it("shows each open night the next suggestion, and none once they run out", () => {
    const pairs = pairNights(["2026-07-29", "2026-07-31", "2026-08-02"], [pick(1), pick(4)]);
    expect([...pairs].map(([date, p]) => [date, p.id])).toEqual([
      ["2026-07-29", 1],
      ["2026-07-31", 4],
    ]);
  });
});

describe("replacePick", () => {
  it("puts the suggestion that came back where the one turned down was", () => {
    const before = [pick(1), pick(2), pick(3)];
    const after = [pick(1), pick(3), pick(9)];
    expect(replacePick(before, before, after, 2).map((p) => p.id)).toEqual([1, 9, 3]);
  });

  it("keeps the order when nothing came back", () => {
    const before = [pick(1), pick(2), pick(3)];
    expect(replacePick(before, before, [pick(1), pick(3)], 2).map((p) => p.id)).toEqual([1, 3]);
  });

  it("keeps a pick added meanwhile, and does not bring back one removed", () => {
    const before = [pick(1), pick(2), pick(3)];
    const now = [pick(1), pick(2), pick(7, false)];
    const after = [pick(1), pick(3), pick(9)];
    expect(replacePick(before, now, after, 2).map((p) => p.id)).toEqual([1, 9, 7]);
  });
});

describe("otherMealsLine", () => {
  it("says when nothing but dinners is planned, and how many other meals are", () => {
    expect(otherMealsLine([plannedMeal()])).toBe(
      "Breakfast, lunch and snacks: nothing planned this week",
    );
    expect(
      otherMealsLine([plannedMeal(), plannedMeal({ meal: "lunch" }), plannedMeal({ meal: "snack" })]),
    ).toBe("Breakfast, lunch and snacks: 2 planned this week");
  });
});

describe("foldedLine", () => {
  it("names a day's dinner, or its first meal, and how many more there are", () => {
    const soup = plannedMeal({ meal: "lunch", recipe: recipeSummary({ title: "Soup" }) });
    const curry = plannedMeal({ meal: "dinner", recipe: recipeSummary({ title: "Curry" }) });
    expect(foldedLine([], 0)).toBe("Nothing planned");
    expect(foldedLine([soup], 1)).toBe("Soup");
    expect(foldedLine([soup, curry], 2)).toBe("Curry and 1 more");
  });

  it("counts a day's meals when none of them is shown", () => {
    expect(foldedLine([], 1)).toBe("1 meal not shown");
    expect(foldedLine([], 3)).toBe("3 meals not shown");
  });
});

describe("the view", () => {
  it("is Dinner until All meals is chosen, and is remembered", () => {
    expect(storedView()).toBe("dinner");
    storeView("all");
    expect(storedView()).toBe("all");
    localStorage.setItem("plan-view", "nonsense");
    expect(storedView()).toBe("dinner");
  });
});
