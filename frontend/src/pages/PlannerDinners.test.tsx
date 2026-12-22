/**
 * The dinner-first week: its view, its open nights, and the suggestion for them.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, mockBackend, type Routes } from "../test/backend";
import { plannedMeal, recipeSummary } from "../test/fixtures";
import { cell, onWednesday } from "../test/planner";
import { renderApp } from "../test/render";

onWednesday();

const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry", servings: 4 });
const bread = recipeSummary({ id: 6, title: "Banana bread" });
const salmon = recipeSummary({ id: 7, title: "Miso salmon" });
const suggested = (recipe: typeof curry) => ({
  id: recipe.id + 100,
  week_start: "2026-07-27",
  recipe,
  suggested: true,
});
const dinner = (day: string, overrides: Parameters<typeof plannedMeal>[0] = {}) =>
  plannedMeal({ entry_id: Number(day.slice(-2)), plan_date: day, recipe: curry, ...overrides });
/** Today's dinner and each later one but Sunday's. */
const allButSunday = ["2026-07-29", "2026-07-30", "2026-07-31", "2026-08-01"].map((d) => dinner(d));

const backend = (routes: Routes) =>
  mockBackend({
    "GET /api/meal-plan/picks": [suggested(salmon), suggested(bread)],
    "GET /api/meal-plan/suggestions": { offered: true, open_nights: 2, notes: {} },
    ...routes,
  });

describe("the dinner-first week", () => {
  it("opens on dinners, and remembers All meals on this device", async () => {
    localStorage.removeItem("plan-view");
    backend({ "GET /api/meal-plan": [dinner("2026-07-30")] });
    const { user, unmount } = renderApp("/plan");
    await screen.findByText(/nothing planned this week/);
    expect(document.querySelectorAll("[data-cell]")).toHaveLength(7);

    await user.click(screen.getByRole("button", { name: "All meals" }));
    expect(document.querySelectorAll("[data-cell]")).toHaveLength(28);
    expect(screen.queryByText(/planned this week/)).not.toBeInTheDocument();

    unmount();
    renderApp("/plan");
    await screen.findByText("Weeknight chicken curry");
    expect(document.querySelectorAll("[data-cell]")).toHaveLength(28);
  });

  it("counts the meals the Dinner view leaves out", async () => {
    localStorage.removeItem("plan-view");
    backend({
      "GET /api/meal-plan": [
        dinner("2026-07-30"),
        dinner("2026-07-30", { entry_id: 90, meal: "lunch", recipe: bread }),
      ],
    });
    renderApp("/plan");
    expect(
      await screen.findByText("Breakfast, lunch and snacks: 1 planned this week"),
    ).toBeVisible();
    const cells = [...document.querySelectorAll("[data-cell]")];
    expect(cells.some((c) => c.textContent!.includes("Banana bread"))).toBe(false);
  });

  it("calls only today's and later nights without a dinner open", async () => {
    backend({ "GET /api/meal-plan": allButSunday });
    renderApp("/plan");
    await screen.findAllByText("Weeknight chicken curry");
    const heads = [...document.querySelectorAll("[data-day]")];
    expect(heads.map((h) => h.textContent!.endsWith("Open"))).toEqual([
      false, false, false, false, false, false, true,
    ]);
  });

  it("does not call a night open whose dinner the label filter hides", async () => {
    const kids = { id: 2, name: "Kids" };
    const dad = { id: 3, name: "Dad" };
    backend({
      "GET /api/labels": [
        { ...kids, meals: 1 },
        { ...dad, meals: 1 },
      ],
      "GET /api/meal-plan": [
        ...allButSunday.map((m) => ({ ...m, labels: [dad] })),
        dinner("2026-08-02", { recipe: bread, labels: [kids] }),
      ],
    });
    renderApp("/plan?label=2");
    await within(cell("dinner", 6)).findByText("Banana bread");
    expect(screen.queryByText("Weeknight chicken curry")).not.toBeInTheDocument();
    expect(screen.queryByText("Open")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: /^Suggestion for/ })).not.toBeInTheDocument();
  });

  it("puts a suggestion on the one open night, once however often it is pressed", async () => {
    let meals = allButSunday;
    const server = backend({
      "GET /api/meal-plan": () => meals,
      "POST /api/meal-plan": () => {
        const added = dinner("2026-08-02", { recipe: salmon });
        meals = [...allButSunday, added];
        return added;
      },
    });
    const { user } = renderApp("/plan");
    const card = await screen.findByRole("region", { name: "Suggestion for 1 open night" });
    await user.dblClick(within(card).getByRole("button", { name: "Add to plan" }));

    expect(await within(cell("dinner", 6)).findByText("Miso salmon")).toBeVisible();
    expect(server.requestsTo("POST /api/meal-plan").map((r) => r.body)).toEqual([
      { plan_date: "2026-08-02", meal: "dinner", recipe_id: 7 },
    ]);
    // No night is left for the other one, and the focus goes on to the picks.
    expect(screen.queryByRole("region", { name: /^Suggestion for/ })).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /^This week's picks/ })).toHaveFocus(),
    );
  });

  it("has the night chosen when several are open, and marks those", async () => {
    const server = backend({
      "GET /api/meal-plan": allButSunday.slice(0, 3),
      "POST /api/meal-plan": dinner("2026-08-01", { recipe: salmon }),
    });
    const { user } = renderApp("/plan");
    const card = await screen.findByRole("region", { name: "Suggestion for 2 open nights" });
    await user.click(within(card).getByRole("button", { name: "Add to plan" }));

    expect(server.requestsTo("POST /api/meal-plan")).toHaveLength(0);
    expect(
      [...document.querySelectorAll("[data-marked]")].map((c) => c.getAttribute("data-cell")),
    ).toEqual(["2026-08-01|dinner", "2026-08-02|dinner"]);
    await user.click(screen.getByRole("button", { name: "Place Miso salmon on Sat dinner" }));
    await waitFor(() => expect(server.requestsTo("POST /api/meal-plan")).toHaveLength(1));
    expect(server.requestsTo("POST /api/meal-plan")[0].body).toEqual({
      plan_date: "2026-08-01",
      meal: "dinner",
      recipe_id: 7,
    });
  });

  it("lets go of a suggestion being placed when the week changes", async () => {
    backend({ "GET /api/meal-plan": [] });
    const { user } = renderApp("/plan");
    await user.click(await screen.findByRole("button", { name: "Add to plan" }));
    expect(screen.getByRole("status")).toHaveTextContent("Miso salmon");
    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("can be tried again when a suggestion could not be added", async () => {
    backend({
      "GET /api/meal-plan": allButSunday,
      "POST /api/meal-plan": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp("/plan");
    await user.click(await screen.findByRole("button", { name: "Add to plan" }));
    expect(await screen.findByText("Server is restarting")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add to plan" })).toHaveAttribute(
      "aria-disabled",
      "false",
    );
  });
});
