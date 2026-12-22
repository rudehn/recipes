/**
 * The Plan page drawn in Tailwind and the design system, part by part.
 *
 * jsdom lays nothing out, so this holds only that nothing is drawn by the old
 * sheet or the browser's own margins; the page was checked by eye as well.
 */

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, type Routes, mockBackend } from "../test/backend";
import { page, plannedMeal, planCost, recipeSummary } from "../test/fixtures";
import { onWednesday } from "../test/planner";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";
import { setViewportWidth } from "../test/viewport";

onWednesday();

const dad = { id: 1, name: "Dad" };
const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry", servings: 4 });
const salmon = recipeSummary({ id: 7, title: "Miso salmon" });
const tacos = recipeSummary({ id: 8, title: "Fish tacos" });

/** Shared with the dialogs of screens still to move. */
const SHARED = ["modal-list", "modal-note", "modal-search", "recipe-picker-dialog"];
/** What widens the page, and draws nothing. */
const HOOKS = ["planner-page"];

const backend = (routes: Routes = {}) =>
  mockBackend({
    "GET /api/labels": [{ ...dad, meals: 1 }],
    "GET /api/meal-plan": [
      plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry, labels: [dad] }),
      plannedMeal({ entry_id: 4, plan_date: "2026-07-30", meal: "lunch", recipe: curry }),
    ],
    "GET /api/meal-plan/picks": [
      { id: 107, week_start: "2026-07-27", recipe: salmon, suggested: true },
      { id: 108, week_start: "2026-07-27", recipe: tacos, suggested: false },
    ],
    "GET /api/meal-plan/suggestions": {
      offered: true,
      open_nights: 3,
      notes: {
        107: {
          cost: 8.94,
          priced: 5,
          total_lines: 6,
          reasons: [{ kind: "fresh", text: "not planned before" }],
        },
      },
    },
    "GET /api/meal-plan/cost": planCost({
      days: [{ plan_date: "2026-07-30", total: 6.2, priced: 9, total_lines: 11 }],
      entries: [{ key: "e3", total: 6.2, priced: 9, total_lines: 11 }],
    }),
    "GET /api/recipes": page([curry]),
    ...routes,
  });

function expectDrawnAnew(element: HTMLElement) {
  expect(oldClassesIn(element).filter((n) => ![...SHARED, ...HOOKS].includes(n))).toEqual([]);
  expectNoBrowserMargins(element);
}

describe("the Plan page", () => {
  it.each([
    ["the week", 1280],
    ["a tablet's days", 800],
    ["a phone's days", 390],
  ])("draws %s with no old class and no browser margins", async (_, width) => {
    setViewportWidth(width);
    backend();
    renderApp("/plan");
    await screen.findAllByRole("link", { name: "Weeknight chicken curry" });
    await screen.findByText(/not planned before/);
    expectDrawnAnew(screen.getByRole("main"));
  });

  it("draws a week that failed the same way", async () => {
    backend({ "GET /api/meal-plan": new HttpError(500, "Down") });
    renderApp("/plan");
    await screen.findByRole("heading", { name: /Couldn't load your meal plan/ });
    expectDrawnAnew(screen.getByRole("main"));
  });

  it.each([
    ["a meal's controls", 1280, /^Actions for/],
    ["a meal's sheet", 390, /^Actions for/],
    ["the picks' sheet", 390, /^This week's picks/],
    ["the labels", 1280, "Labels"],
    ["the recipe picker", 1280, "Add dinner, Fri Jul 31"],
  ])("draws %s the same way", async (_, width, name) => {
    setViewportWidth(width);
    backend();
    const { user } = renderApp("/plan");
    await screen.findAllByRole("link", { name: "Weeknight chicken curry" });
    await user.click((await screen.findAllByRole("button", { name }))[0]);
    const dialog = await screen.findByRole("dialog");
    expectDrawnAnew(dialog);
  });

  it("draws the days a meal repeats on, and where it can go, the same way", async () => {
    setViewportWidth(390);
    backend();
    const { user } = renderApp("/plan");
    await user.click((await screen.findAllByRole("button", { name: /^Actions for/ }))[0]);
    const sheet = await screen.findByRole("dialog");
    await user.click(within(sheet).getByRole("button", { name: /^Repeat/ }));
    expectDrawnAnew(sheet);
    await user.click(within(sheet).getByRole("button", { name: "Back" }));
    await user.click(within(sheet).getByRole("button", { name: "Move to…" }));
    expectDrawnAnew(sheet);
  });
});
