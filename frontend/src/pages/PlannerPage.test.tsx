/**
 * The planner's week: its days and meals, the weeks either side, and the plain
 * writes and failures of a meal added from a cell or removed.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { MEAL_LABELS } from "../components/planner/plan";
import { HttpError, mockBackend } from "../test/backend";
import { plannedMeal, page, recipeSummary } from "../test/fixtures";
import { MEAL_ORDER, cell, loadedRange, onWednesday } from "../test/planner";
import { renderApp } from "../test/render";

onWednesday();

describe("PlannerPage", () => {
  it("shows the week containing today, Monday first", async () => {
    const backend = mockBackend({ "GET /api/meal-plan": [] });
    renderApp("/plan");

    await waitFor(() => expect(backend.requestsTo("GET /api/meal-plan")).toHaveLength(1));
    expect(loadedRange(backend)).toEqual(["2026-07-27", "2026-08-02"]);
    expect(screen.getByText("Jul 27 - Aug 2")).toBeInTheDocument();

    const heads = document.querySelectorAll("[data-day] h2");
    expect([...heads].map((h) => h.textContent)).toEqual([
      "MonJul 27",
      "TueJul 28",
      "TodayJul 29",
      "ThuJul 30",
      "FriJul 31",
      "SatAug 1",
      "SunAug 2",
    ]);
  });

  it("marks today's column", async () => {
    mockBackend({ "GET /api/meal-plan": [] });
    renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");

    const today = document.querySelectorAll('[aria-current="date"]');
    expect(today).toHaveLength(1);
    expect(today[0]).toHaveTextContent("Jul 29");
  });

  it("has a row for every meal of the day in All meals", async () => {
    mockBackend({ "GET /api/meal-plan": [] });
    renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");

    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(
      MEAL_ORDER.map((meal) => MEAL_LABELS[meal]),
    );
    expect(document.querySelectorAll("[data-cell]")).toHaveLength(28);
  });

  it("puts a planned meal in its own day and meal cell", async () => {
    mockBackend({
      "GET /api/meal-plan": [
        plannedMeal({
          plan_date: "2026-07-29",
          meal: "dinner",
          recipe: recipeSummary({ id: 5, title: "Weeknight chicken curry" }),
        }),
      ],
    });
    renderApp("/plan");

    expect(await screen.findByText("Weeknight chicken curry")).toBeInTheDocument();
    expect(cell("dinner", 2)).toHaveTextContent("Weeknight chicken curry");
    expect(cell("lunch", 2)).not.toHaveTextContent("Weeknight chicken curry");
    expect(cell("dinner", 1)).not.toHaveTextContent("Weeknight chicken curry");
  });

  it("links a planned meal to its recipe", async () => {
    mockBackend({
      "GET /api/meal-plan": [
        plannedMeal({ recipe: recipeSummary({ id: 5, title: "Weeknight chicken curry" }) }),
      ],
    });
    renderApp("/plan");

    expect(await screen.findByRole("link", { name: "Weeknight chicken curry" })).toHaveAttribute(
      "href",
      "/recipes/5",
    );
  });

  it("steps back and forward a week at a time", async () => {
    const backend = mockBackend({ "GET /api/meal-plan": [] });
    const { user } = renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");

    await user.click(screen.getByRole("button", { name: "Previous week" }));
    await waitFor(() => expect(loadedRange(backend)).toEqual(["2026-07-20", "2026-07-26"]));

    await user.click(screen.getByRole("button", { name: "Next week" }));
    await user.click(screen.getByRole("button", { name: "Next week" }));
    await waitFor(() => expect(loadedRange(backend)).toEqual(["2026-08-03", "2026-08-09"]));
  });

  it("comes back to this week", async () => {
    const backend = mockBackend({ "GET /api/meal-plan": [] });
    const { user } = renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");

    await user.click(screen.getByRole("button", { name: "Previous week" }));
    await waitFor(() => expect(loadedRange(backend)).toEqual(["2026-07-20", "2026-07-26"]));

    await user.click(screen.getByRole("button", { name: "Today" }));
    await waitFor(() => expect(loadedRange(backend)).toEqual(["2026-07-27", "2026-08-02"]));
  });

  it("carries the week being viewed into the grocery list, from today in this week only", async () => {
    mockBackend({ "GET /api/meal-plan": [] });
    const { user } = renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");
    const link = () => screen.getByRole("link", { name: /grocery list/i });

    expect(link()).toHaveAttribute("href", "/groceries?start=2026-07-29&end=2026-08-02");

    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(link()).toHaveAttribute("href", "/groceries?start=2026-08-03&end=2026-08-09");

    await user.click(screen.getByRole("button", { name: "Previous week" }));
    await user.click(screen.getByRole("button", { name: "Previous week" }));
    expect(link()).toHaveAttribute("href", "/groceries?start=2026-07-20&end=2026-07-26");
  });

  it("plans a recipe into the cell whose add button was pressed", async () => {
    const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
    const backend = mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/recipes": page([curry, recipeSummary({ id: 6, title: "Banana bread" })]),
      "POST /api/meal-plan": plannedMeal({ recipe: curry }),
    });
    const { user } = renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");

    await user.click(await within(cell("lunch", 4)).findByRole("button", { name: /^Add lunch/ }));
    expect(await screen.findByRole("heading", { name: "Add to Friday lunch" })).toBeVisible();
    await user.click(await screen.findByRole("button", { name: /Weeknight chicken curry/ }));

    await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/meal-plan")[0].body).toEqual({
      plan_date: "2026-07-31",
      meal: "lunch",
      recipe_id: 5,
    });
  });

  it("closes the picker and reloads the week after planning a meal", async () => {
    const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
    const backend = mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/recipes": page([curry]),
      "POST /api/meal-plan": plannedMeal({ recipe: curry }),
    });
    const { user } = renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");

    await user.click(await within(cell("dinner", 0)).findByRole("button", { name: /^Add dinner/ }));
    await user.click(await screen.findByRole("button", { name: /Weeknight chicken curry/ }));

    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Add to Monday dinner" })).not.toBeInTheDocument(),
    );
    expect(backend.requestsTo("GET /api/meal-plan").length).toBeGreaterThan(1);
  });

  it("removes a planned meal", async () => {
    const backend = mockBackend({
      "GET /api/meal-plan": [
        plannedMeal({ entry_id: 3, recipe: recipeSummary({ title: "Weeknight chicken curry" }) }),
      ],
      "DELETE /api/meal-plan/:id": undefined,
    });
    const { user } = renderApp("/plan");

    await user.click(
      await screen.findByRole("button", { name: "Actions for Weeknight chicken curry" }),
    );
    await user.click(screen.getByRole("button", { name: /^Remove from/ }));

    await waitFor(() =>
      expect(backend.requestsTo("DELETE /api/meal-plan/:id")).toHaveLength(1),
    );
    expect(backend.requestsTo("DELETE /api/meal-plan/:id")[0].path).toBe("/api/meal-plan/3");
  });

  it("keeps the focus in the cell of a meal that was removed", async () => {
    let meals = [plannedMeal({ entry_id: 3, plan_date: "2026-07-29" })];
    mockBackend({
      "GET /api/meal-plan": () => meals,
      "DELETE /api/meal-plan/:id": () => {
        meals = [];
      },
    });
    const { user } = renderApp("/plan");
    await user.click(await screen.findByRole("button", { name: /^Actions for/ }));
    await user.click(await screen.findByRole("button", { name: /^Remove from/ }));

    await within(cell("dinner", 2)).findByRole("button", { name: /^Add dinner/ });
    await waitFor(() => expect(cell("dinner", 2)).toHaveFocus());
  });

  it("reports a failed load instead of showing an empty week", async () => {
    mockBackend({ "GET /api/meal-plan": new HttpError(500, "Database is down") });
    renderApp("/plan");

    expect(
      await screen.findByRole("heading", { name: /Couldn't load your meal plan/ }),
    ).toBeInTheDocument();
    expect(screen.getByText(/^Database is down\. Nothing has been lost/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-cell]")).toHaveLength(0);
  });

  it("keeps the planner's wider page when its first load fails", async () => {
    // The width hangs on the address, not on what the page shows; were it on
    // the grid, a failed load would drop the page back to the others' width.
    mockBackend({ "GET /api/meal-plan": new HttpError(500, "Database is down") });
    renderApp("/plan");
    await screen.findByRole("heading", { name: /Couldn't load your meal plan/ });

    expect(screen.getByRole("main")).toHaveClass("max-w-planner");
    expect(screen.getByRole("main")).not.toHaveClass("max-w-page");
  });

  it("retries a failed load", async () => {
    let attempt = 0;
    const backend = mockBackend({
      "GET /api/meal-plan": () =>
        ++attempt === 1 ? new HttpError(503, "Server is restarting") : [],
    });
    const { user } = renderApp("/plan");
    await screen.findByRole("heading", { name: /Couldn't load your meal plan/ });

    await user.click(screen.getByRole("button", { name: /try again/i }));

    await waitFor(() => expect(document.querySelectorAll("[data-cell]")).toHaveLength(28));
    expect(backend.requestsTo("GET /api/meal-plan")).toHaveLength(2);
  });

  it("says so when a meal could not be planned, and keeps the picker open", async () => {
    // Silently closing the picker would look exactly like a meal that was
    // planned, and the week would come back without it.
    const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
    mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/recipes": page([curry]),
      "POST /api/meal-plan": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp("/plan");
    await screen.findByText("Jul 27 - Aug 2");

    await user.click(await within(cell("dinner", 0)).findByRole("button", { name: /^Add dinner/ }));
    await user.click(await screen.findByRole("button", { name: /Weeknight chicken curry/ }));

    expect(await screen.findByText("Server is restarting")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Add to Monday dinner" })).toBeVisible();
  });

  it("says so when a planned meal could not be removed", async () => {
    const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
    mockBackend({
      "GET /api/meal-plan": [plannedMeal({ entry_id: 9, plan_date: "2026-07-27", meal: "dinner", recipe: curry })],
      "DELETE /api/meal-plan/:id": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp("/plan");
    await screen.findByText("Weeknight chicken curry");

    await user.click(within(cell("dinner", 0)).getByRole("button", { name: /actions for/i }));
    await user.click(screen.getByRole("button", { name: /^Remove from/ }));

    expect(await screen.findByText("Server is restarting")).toBeInTheDocument();
    expect(screen.getByText("Weeknight chicken curry")).toBeInTheDocument();
  });

  it("keeps the week on screen when a refresh fails", async () => {
    const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
    let attempt = 0;
    mockBackend({
      "GET /api/meal-plan": () =>
        ++attempt === 1
          ? [plannedMeal({ entry_id: 9, plan_date: "2026-07-27", meal: "dinner", recipe: curry })]
          : new HttpError(503, "Server is restarting"),
      "DELETE /api/meal-plan/:id": undefined,
    });
    const { user } = renderApp("/plan");
    await screen.findByText("Weeknight chicken curry");

    await user.click(within(cell("dinner", 0)).getByRole("button", { name: /actions for/i }));
    await user.click(screen.getByRole("button", { name: /^Remove from/ }));

    expect(await screen.findByText(/Showing the last version that loaded/)).toBeInTheDocument();
    expect(document.querySelectorAll("[data-cell]")).toHaveLength(28);
    expect(screen.queryByText(/Couldn't load your meal plan/)).not.toBeInTheDocument();
  });
});
