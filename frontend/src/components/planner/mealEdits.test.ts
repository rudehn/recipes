/**
 * Every edit to a planned meal, for a one-off and for a day of a repeat,
 * down to the request it sends and what the page is told to do after it.
 */

import { describe, expect, it } from "vitest";

import type { PlannedMeal } from "../../api";
import { mockBackend, type MockBackend } from "../../test/backend";
import { plannedMeal, recipeSummary } from "../../test/fixtures";
import { onWednesday } from "../../test/planner";
import { allowsFrom, asksScope, mealEdits, type EditOutcome } from "./mealEdits";

onWednesday();

const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry", servings: 4 });
const dad = { id: 1, name: "Dad" };

/** A one-off on Thursday dinner, a row of its own. */
const oneOff = plannedMeal({
  entry_id: 3,
  plan_date: "2026-07-30",
  recipe: curry,
  servings: 2,
  labels: [dad],
});

/** Thursday dinner as a day of repeat 1, every day, with no row of its own. */
const repeated = plannedMeal({
  entry_id: null,
  key: "r1-2026-07-30",
  plan_date: "2026-07-30",
  recipe: curry,
  servings: 2,
  labels: [dad],
  repeat: { id: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], starts_on: "2026-07-20", ends_on: null },
});

const saved = plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry, servings: 6 });

function backend() {
  return mockBackend({
    "PATCH /api/meal-plan/:id": saved,
    "DELETE /api/meal-plan/:id": undefined,
    "POST /api/meal-plan": saved,
    "POST /api/meal-plan/:id/repeat": repeated.repeat,
    "PATCH /api/meal-plan/repeats/:id/days/:day": undefined,
    "DELETE /api/meal-plan/repeats/:id/days/:day": undefined,
    "POST /api/meal-plan/repeats/:id/days/:day/stop": saved,
    "POST /api/meal-plan/repeats/:id/days/:day/move": saved,
  });
}

/** The one request an edit sent, as the server saw it. */
function sent(b: MockBackend) {
  expect(b.requests).toHaveLength(1);
  const [r] = b.requests;
  return {
    to: `${r.method} ${r.path}`,
    query: Object.fromEntries(r.searchParams),
    body: r.body,
  };
}

const RELOAD: EditOutcome = { kind: "reload", labels: false };
const SATURDAY_LUNCH = { date: "2026-08-01", meal: "lunch" } as const;

interface Case {
  edit: string;
  meal: PlannedMeal;
  run: (meal: PlannedMeal) => Promise<EditOutcome>;
  request: ReturnType<typeof sent>;
  outcome: EditOutcome;
}

const cases: Case[] = [
  {
    edit: "change",
    meal: oneOff,
    run: (m) => mealEdits.change(m, { servings: 6, labelIds: [1, 2] }),
    request: {
      to: "PATCH /api/meal-plan/3",
      query: {},
      body: { servings: 6, label_ids: [1, 2] },
    },
    outcome: { kind: "saved", meal: saved, servings: true, labels: true },
  },
  {
    edit: "change",
    meal: repeated,
    run: (m) => mealEdits.change(m, { servings: 6, labelIds: [1, 2] }, "from"),
    request: {
      to: "PATCH /api/meal-plan/repeats/1/days/2026-07-30",
      query: {},
      body: { scope: "from", servings: 6, label_ids: [1, 2], today: "2026-07-29" },
    },
    outcome: { kind: "reload", labels: true },
  },
  {
    edit: "move",
    meal: oneOff,
    run: (m) => mealEdits.move(m, SATURDAY_LUNCH),
    request: {
      to: "PATCH /api/meal-plan/3",
      query: {},
      body: { plan_date: "2026-08-01", meal: "lunch" },
    },
    outcome: RELOAD,
  },
  {
    edit: "move",
    meal: repeated,
    run: (m) => mealEdits.move(m, SATURDAY_LUNCH),
    request: {
      to: "POST /api/meal-plan/repeats/1/days/2026-07-30/move",
      query: {},
      body: { plan_date: "2026-08-01", meal: "lunch" },
    },
    outcome: RELOAD,
  },
  ...[oneOff, repeated].map((meal) => ({
    edit: "copy",
    meal,
    run: (m: PlannedMeal) => mealEdits.copy(m, SATURDAY_LUNCH),
    request: {
      to: "POST /api/meal-plan",
      query: {},
      body: { plan_date: "2026-08-01", meal: "lunch", recipe_id: 5, servings: 2, label_ids: [1] },
    },
    outcome: RELOAD,
  })),
  {
    edit: "remove",
    meal: oneOff,
    run: (m) => mealEdits.remove(m),
    request: { to: "DELETE /api/meal-plan/3", query: {}, body: null },
    outcome: RELOAD,
  },
  {
    edit: "remove",
    meal: repeated,
    run: (m) => mealEdits.remove(m, "day"),
    request: {
      to: "DELETE /api/meal-plan/repeats/1/days/2026-07-30",
      query: { scope: "day", today: "2026-07-29" },
      body: null,
    },
    outcome: RELOAD,
  },
  {
    edit: "setRepeat",
    meal: oneOff,
    run: (m) => mealEdits.setRepeat(m, [3]),
    request: {
      to: "POST /api/meal-plan/3/repeat",
      query: {},
      body: { weekdays: [3], today: "2026-07-29" },
    },
    outcome: RELOAD,
  },
  {
    edit: "setRepeat",
    meal: repeated,
    run: (m) => mealEdits.setRepeat(m, [0, 1, 2, 3, 4]),
    request: {
      to: "PATCH /api/meal-plan/repeats/1/days/2026-07-30",
      query: {},
      body: { scope: "from", weekdays: [0, 1, 2, 3, 4], today: "2026-07-29" },
    },
    outcome: RELOAD,
  },
];

describe("mealEdits", () => {
  it.each(cases.map((c) => [c.edit, c.meal.repeat ? "a repeated meal" : "a one-off", c] as const))(
    "%s on %s",
    async (_edit, _kind, { meal, run, request, outcome }) => {
      const b = backend();
      expect(await run(meal)).toEqual(outcome);
      expect(sent(b)).toEqual(request);
    },
  );

  it("changes only what it is given, and says the labels moved only when they did", async () => {
    const b = backend();
    expect(await mealEdits.change(oneOff, { servings: null })).toEqual({
      kind: "saved",
      meal: saved,
      servings: true,
      labels: false,
    });
    expect(await mealEdits.change(repeated, { servings: null }, "day")).toEqual(RELOAD);
    expect(b.requests.map((r) => r.body)).toEqual([
      { servings: null },
      { scope: "day", servings: null, today: "2026-07-29" },
    ]);
  });

  it("changes and removes a day changed on its own through its repeat, not as a row", async () => {
    // A day with servings of its own has a row, but is still the repeat's.
    const b = backend();
    const own = { ...repeated, entry_id: 8, key: "e8" };
    await mealEdits.change(own, { servings: 3 }, "day");
    await mealEdits.remove(own, "day");
    expect(b.requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      "PATCH /api/meal-plan/repeats/1/days/2026-07-30",
      "DELETE /api/meal-plan/repeats/1/days/2026-07-30",
    ]);
  });

  it("refuses a repeated meal's change or removal with no scope, rather than choosing one", async () => {
    const b = backend();
    await expect(mealEdits.change(repeated, { servings: 3 })).rejects.toThrow(/needs a scope/);
    await expect(mealEdits.remove(repeated)).rejects.toThrow(/needs a scope/);
    expect(b.requests).toHaveLength(0);
  });

  it("refuses a one-off with no row, which the server never answers", async () => {
    const b = backend();
    await expect(mealEdits.remove({ ...oneOff, entry_id: null })).rejects.toThrow(
      /is always a row/,
    );
    expect(b.requests).toHaveLength(0);
  });

  it("stops a repeat after its day for Just this day", async () => {
    const b = backend();
    expect(await mealEdits.setRepeat(repeated, null)).toEqual(RELOAD);
    expect(sent(b)).toEqual({
      to: "POST /api/meal-plan/repeats/1/days/2026-07-30/stop",
      query: {},
      body: { today: "2026-07-29" },
    });
  });

  it("sends nothing for days a meal already repeats on", async () => {
    const b = backend();
    expect(await mealEdits.setRepeat(oneOff, null)).toEqual({ kind: "nothing" });
    expect(await mealEdits.setRepeat(repeated, [0, 1, 2, 3, 4, 5, 6])).toEqual({
      kind: "nothing",
    });
    expect(b.requests).toHaveLength(0);
  });

  it("sends nothing for a meal moved or copied onto its own cell", async () => {
    const b = backend();
    const own = { date: "2026-07-30", meal: "dinner" } as const;
    for (const meal of [oneOff, repeated]) {
      expect(await mealEdits.move(meal, own)).toEqual({ kind: "nothing" });
      expect(await mealEdits.copy(meal, own)).toEqual({ kind: "nothing" });
    }
    expect(b.requests).toHaveLength(0);
  });

  it("copies a meal on the recipe's own servings and no labels with neither sent", async () => {
    const b = backend();
    await mealEdits.copy({ ...oneOff, servings: null, labels: [] }, SATURDAY_LUNCH);
    expect(sent(b).body).toEqual({ plan_date: "2026-08-01", meal: "lunch", recipe_id: 5 });
  });

  it("asks a scope of a repeated meal only, and offers From this day on from today", () => {
    expect(asksScope(oneOff)).toBe(false);
    expect(asksScope(repeated)).toBe(true);
    expect(asksScope({ ...repeated, entry_id: 8 })).toBe(true);
    expect(allowsFrom(repeated)).toBe(true);
    expect(allowsFrom({ ...repeated, plan_date: "2026-07-29" })).toBe(true);
    expect(allowsFrom({ ...repeated, plan_date: "2026-07-28" })).toBe(false);
  });
});
