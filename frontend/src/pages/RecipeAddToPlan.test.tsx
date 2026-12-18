import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PlannedMeal } from "../api";
import { HttpError, mockBackend, type MockRequest, type Routes } from "../test/backend";
import { plannedMeal, recipe, recipeSummary } from "../test/fixtures";
import { renderApp, type AppRender } from "../test/render";

const curry = recipe({ id: 1, title: "Weeknight chicken curry", servings: 4 });

type User = AppRender["user"];

/**
 * A backend whose plan takes what is posted to it, so the page's reload after
 * an add reads the new meal back, as the real one would.
 */
function planBackend(routes: Routes = {}) {
  const meals: PlannedMeal[] = [];
  const backend = mockBackend({
    "GET /api/recipes/:id": curry,
    "GET /api/meal-plan": () => meals,
    "POST /api/meal-plan": (req: MockRequest) => {
      const body = req.body as { plan_date: string; meal: PlannedMeal["meal"] };
      const added = plannedMeal({
        plan_date: body.plan_date,
        meal: body.meal,
        recipe: recipeSummary({ id: 1, title: curry.title }),
      });
      meals.push(added);
      return added;
    },
    ...routes,
  });
  return backend;
}

async function openChooser(user: User): Promise<HTMLElement> {
  await user.click(await screen.findByRole("button", { name: "Add to plan" }));
  return screen.findByRole("dialog", { name: "Add to plan" });
}

function dayField(chooser: HTMLElement): HTMLElement {
  return within(chooser).getByRole("combobox", { name: "Day" });
}

function mealGroup(chooser: HTMLElement): HTMLElement {
  return within(chooser).getByRole("group", { name: "Meal" });
}

function pressedMeal(chooser: HTMLElement): string | null {
  const pressed = within(mealGroup(chooser))
    .getAllByRole("button")
    .find((b) => b.getAttribute("aria-pressed") === "true");
  return pressed?.textContent ?? null;
}

async function chooseDay(user: User, chooser: HTMLElement, name: string) {
  await user.click(dayField(chooser));
  await user.click(await screen.findByRole("option", { name }));
}

async function chooseMeal(user: User, chooser: HTMLElement, name: string) {
  await user.click(within(mealGroup(chooser)).getByRole("button", { name }));
}

describe("Add to plan", () => {
  // A Wednesday, so this week runs Monday 14 to Sunday 20 December.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 16, 12));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("opens on today and dinner, offering today through next Sunday", async () => {
    planBackend();
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    expect(dayField(chooser)).toHaveTextContent("Today, Wed Dec 16");
    expect(pressedMeal(chooser)).toBe("Dinner");
    expect(within(chooser).getByRole("button", { name: "Add to Wed Dec 16" })).toBeEnabled();

    await user.click(dayField(chooser));
    const days = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(days).toEqual([
      "Today, Wed Dec 16",
      "Tomorrow, Thu Dec 17",
      "Fri Dec 18",
      "Sat Dec 19",
      "Sun Dec 20",
      "Mon Dec 21",
      "Tue Dec 22",
      "Wed Dec 23",
      "Thu Dec 24",
      "Fri Dec 25",
      "Sat Dec 26",
      "Sun Dec 27",
    ]);
    expect(screen.queryByRole("option", { name: /Dec 14/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: /Dec 15/ })).not.toBeInTheDocument();
  });

  it("labels the meal where it can be seen, as it does the day", async () => {
    planBackend();
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    expect(within(chooser).getByText("Day")).toBeVisible();
    const label = within(chooser).getByText("Meal");
    expect(label).toBeVisible();
    expect(mealGroup(chooser)).not.toContainElement(label);
  });

  it("opens a breakfast-only recipe on breakfast", async () => {
    planBackend({ "GET /api/recipes/:id": { ...curry, meals: ["breakfast"] } });
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    expect(pressedMeal(chooser)).toBe("Breakfast");
  });

  it("adds a one-off meal on the chosen day and says so", async () => {
    const backend = planBackend();
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    await chooseDay(user, chooser, "Tomorrow, Thu Dec 17");
    await chooseMeal(user, chooser, "Lunch");
    await user.click(within(chooser).getByRole("button", { name: "Add to Thu Dec 17" }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Add to plan" })).not.toBeInTheDocument(),
    );
    expect(backend.requestsTo("POST /api/meal-plan").map((r) => r.body)).toEqual([
      { plan_date: "2026-12-17", meal: "lunch", recipe_id: 1, servings: null },
    ]);
    expect(screen.getByRole("status")).toHaveTextContent("Added to Thu Dec 17, lunch.");
    expect(await screen.findByText("On the plan · Thu Dec 17")).toBeInTheDocument();
    expect(backend.requestsTo("GET /api/meal-plan")).toHaveLength(2);
  });

  it("clears the last add's status when the chooser opens again", async () => {
    planBackend();
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);
    await user.click(within(chooser).getByRole("button", { name: "Add to Wed Dec 16" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Added to Wed Dec 16, dinner.");

    await openChooser(user);

    expect(screen.getByRole("status")).toHaveTextContent(/^$/);
  });

  it("makes one meal from two fast taps on Add", async () => {
    let answer: (value: unknown) => void = () => {};
    const backend = planBackend({
      "POST /api/meal-plan": () => new Promise((resolve) => (answer = resolve)),
    });
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    // In one tick, before React has drawn the button disabled.
    const add = within(chooser).getByRole("button", { name: "Add to Wed Dec 16" });
    fireEvent.click(add);
    fireEvent.click(add);
    await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
    answer(plannedMeal({ plan_date: "2026-12-16", recipe: recipeSummary({ id: 1 }) }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Add to plan" })).not.toBeInTheDocument(),
    );
    expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1);
  });

  it("keeps the choice and says so when the add fails", async () => {
    planBackend({ "POST /api/meal-plan": new HttpError(500, "Database is down") });
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    await chooseDay(user, chooser, "Tomorrow, Thu Dec 17");
    await user.click(within(chooser).getByRole("button", { name: "Add to Thu Dec 17" }));

    expect(
      await within(chooser).findByText("Couldn't add it to the plan. Try again."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Add to plan" })).toBe(chooser);
    expect(dayField(chooser)).toHaveTextContent("Tomorrow, Thu Dec 17");
    expect(within(chooser).getByRole("button", { name: "Add to Thu Dec 17" })).toBeEnabled();
  });

  it("says under the actions when an add fails after the chooser was closed", async () => {
    let answer: (value: unknown) => void = () => {};
    planBackend({ "POST /api/meal-plan": () => new Promise((resolve) => (answer = resolve)) });
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    await chooseMeal(user, chooser, "Lunch");
    await user.click(within(chooser).getByRole("button", { name: "Add to Wed Dec 16" }));
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.queryByRole("dialog", { name: "Add to plan" })).not.toBeInTheDocument(),
    );
    answer(new HttpError(500, "Database is down"));

    // Under the actions, where the add was asked for.
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "Couldn't add it to Wed Dec 16, lunch. Try again.",
      ),
    );

    // Opening the chooser again is the next try, so the page stops saying it.
    await openChooser(user);
    expect(screen.getByRole("status")).toHaveTextContent(/^$/);
  });

  it("adds to a day next week", async () => {
    const backend = planBackend();
    const { user } = renderApp("/recipes/1");
    const chooser = await openChooser(user);

    await chooseDay(user, chooser, "Tue Dec 22");
    await user.click(within(chooser).getByRole("button", { name: "Add to Tue Dec 22" }));

    await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
    expect(backend.requestsTo("POST /api/meal-plan")[0].body).toMatchObject({
      plan_date: "2026-12-22",
      meal: "dinner",
    });
  });
});
