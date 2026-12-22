/**
 * Two things at once on the Plan page: a press that also closes a meal's
 * controls, a second press before the first is answered, and answers that
 * come late. Nothing the owner chose is lost, and nothing is done twice.
 */

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, mockBackend, type MockRequest } from "../test/backend";
import { page, plannedMeal, recipeSummary } from "../test/fixtures";
import { cell, onWednesday } from "../test/planner";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

onWednesday();

const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry", servings: 4 });
const soup = recipeSummary({ id: 6, title: "Soup" });
const taco = recipeSummary({ id: 7, title: "Taco" });
const rice = recipeSummary({ id: 8, title: "Rice" });
const kids = { id: 2, name: "Kids" };
const pick = (recipe: typeof curry, suggested = true) => ({
  id: recipe.id + 100,
  week_start: "2026-07-27",
  recipe,
  suggested,
});
const oneOff = plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry });
const repeated = plannedMeal({
  entry_id: null,
  key: "r1-2026-07-30",
  plan_date: "2026-07-30",
  recipe: curry,
  repeat: { id: 1, weekdays: [3], starts_on: "2026-07-20", ends_on: null },
});
const SUGGESTIONS = { offered: true, open_nights: 4, notes: {} };

// Only whether they were asked for matters here.
const RECIPE = new HttpError(404, "No such recipe");
const COST = new HttpError(404, "No prices");

/** An answer held back until it is let go. */
function held<T>(value: T) {
  let release = () => {};
  const answer = new Promise<T>((resolve) => (release = () => resolve(value)));
  return { answer, release: () => release() };
}

async function openControls(user: ReturnType<typeof renderApp>["user"]) {
  await user.click(
    await screen.findByRole("button", { name: "Actions for Weeknight chicken curry" }),
  );
  return screen.findByRole("dialog");
}

describe("a meal's controls, closed by something else", () => {
  it("save a one-off's changes before its title opens the recipe", async () => {
    const backend = mockBackend({
      "GET /api/labels": [{ ...kids, meals: 0 }],
      "GET /api/meal-plan": [oneOff],
      "GET /api/recipes/:id": RECIPE,
      "GET /api/meal-plan/cost": COST,
      "PATCH /api/meal-plan/:id": { ...oneOff, labels: [kids] },
    });
    const { user } = renderApp("/plan");
    const controls = await openControls(user);
    await user.click(within(controls).getByRole("button", { name: "Kids" }));
    await user.click(within(controls).getByRole("link", { name: curry.title }));

    await waitFor(() => expect(backend.requestsTo("GET /api/recipes/:id")).not.toHaveLength(0));
    expect(backend.requestsTo("PATCH /api/meal-plan/:id").map((r) => r.body)).toEqual([
      { label_ids: [2] },
    ]);
  });

  it("stay on the page when those changes could not be saved", async () => {
    const backend = mockBackend({
      "GET /api/labels": [{ ...kids, meals: 0 }],
      "GET /api/meal-plan": [oneOff],
      "GET /api/recipes/:id": RECIPE,
      "GET /api/meal-plan/cost": COST,
      "PATCH /api/meal-plan/:id": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp("/plan");
    const controls = await openControls(user);
    await user.click(within(controls).getByRole("button", { name: "Kids" }));
    await user.click(within(controls).getByRole("link", { name: curry.title }));

    expect(await screen.findByText("Server is restarting")).toBeVisible();
    expect(backend.requestsTo("GET /api/recipes/:id")).toHaveLength(0);
  });

  it("ask about a repeated meal's changes before its title opens the recipe", async () => {
    setViewportWidth(375);
    const backend = mockBackend({
      "GET /api/meal-plan": [repeated],
      "GET /api/recipes/:id": RECIPE,
      "PATCH /api/meal-plan/repeats/:id/days/:day": repeated,
    });
    const { user } = renderApp("/plan");
    const controls = await openControls(user);
    await user.click(within(controls).getByRole("button", { name: "More servings" }));
    await user.click(within(controls).getByRole("link", { name: curry.title }));
    expect(backend.requestsTo("GET /api/recipes/:id")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: /^Just this day/ }));

    await waitFor(() => expect(backend.requestsTo("GET /api/recipes/:id")).not.toHaveLength(0));
    expect(backend.requests.filter((r) => r.path.includes("/repeats/"))).toHaveLength(1);
  });

  it("keep the press that closes them off the page while a question waits", async () => {
    mockBackend({
      "GET /api/labels": [{ ...kids, meals: 0 }],
      "GET /api/meal-plan": [repeated],
      "GET /api/recipes/:id": RECIPE,
    });
    const { user } = renderApp("/plan");
    const controls = await openControls(user);
    const backdrop = () => document.querySelector("[data-backdrop]");
    expect(backdrop()).toBeNull();
    await user.click(within(controls).getByRole("button", { name: "Kids" }));
    await user.click(backdrop()!);

    expect(await screen.findByText("Which days get these changes?")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(backdrop()).toBeNull());
  });

  it("keep the focus in them while a question waits, so the keyboard cannot leave either", async () => {
    const backend = mockBackend({
      "GET /api/labels": [{ ...kids, meals: 0 }],
      "GET /api/meal-plan": [repeated],
    });
    const { user } = renderApp("/plan");
    const controls = await openControls(user);
    const kidsChoice = within(controls).getByRole("button", { name: "Kids" });
    await user.click(kidsChoice);
    act(() => screen.getByRole("button", { name: "Next week" }).focus());
    await user.keyboard("{Enter}");

    expect(controls).toContainElement(document.activeElement as HTMLElement);
    expect(screen.getByText("Jul 27 - Aug 2")).toBeVisible();
    expect(backend.requestsTo("GET /api/meal-plan")).toHaveLength(1);
  });

  it("wait for a label being made, and put it on the meal", async () => {
    const guests = { id: 9, name: "Guests" };
    const making = held(guests);
    const backend = mockBackend({
      "GET /api/labels": [],
      "POST /api/labels": () => making.answer,
      "GET /api/meal-plan": [oneOff],
      "GET /api/recipes/:id": RECIPE,
      "GET /api/meal-plan/cost": COST,
      "PATCH /api/meal-plan/:id": { ...oneOff, labels: [guests] },
    });
    const { user } = renderApp("/plan");
    const controls = await openControls(user);
    await user.click(within(controls).getByRole("button", { name: "+ New" }));
    await user.keyboard("Guests{Enter}");
    await user.click(document.querySelector("[data-backdrop]")!);
    making.release();

    await waitFor(() =>
      expect(backend.requestsTo("PATCH /api/meal-plan/:id").map((r) => r.body)).toEqual([
        { label_ids: [9] },
      ]),
    );
    expect(await within(cell("dinner", 3)).findByText("Guests")).toBeVisible();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("late answers", () => {
  it("leave a saved label on the meal when its servings are answered after", async () => {
    const serving = held({ ...oneOff, servings: 5 });
    const backend = mockBackend({
      "GET /api/labels": [{ ...kids, meals: 0 }],
      "GET /api/meal-plan": [oneOff],
      "GET /api/recipes/:id": RECIPE,
      "GET /api/meal-plan/cost": COST,
      "PATCH /api/meal-plan/:id": (req: MockRequest) =>
        "servings" in (req.body as object)
          ? serving.answer
          : { ...oneOff, labels: [kids] },
    });
    const { user } = renderApp("/plan");
    const controls = await openControls(user);
    await user.click(within(controls).getByRole("button", { name: "More servings" }));
    await user.click(within(controls).getByRole("button", { name: "Kids" }));
    await user.keyboard("{Escape}");
    const card = within(cell("dinner", 3));
    await waitFor(() => expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(2));
    expect(await card.findByText("Kids")).toBeVisible();

    const asked = backend.requestsTo("GET /api/meal-plan/cost").length;
    serving.release();
    // The cost is asked for again once the servings are on the page.
    await waitFor(() =>
      expect(backend.requestsTo("GET /api/meal-plan/cost").length).toBeGreaterThan(asked),
    );
    expect(card.getByText("Kids")).toBeVisible();
    expect(card.getByText("Serves 5")).toBeVisible();
  });

  it("keep a pick added while another suggestion is on its way", async () => {
    const turned = held([pick(taco)]);
    const backend = mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/meal-plan/picks": [pick(soup)],
      "GET /api/meal-plan/suggestions": SUGGESTIONS,
      "POST /api/meal-plan/picks/:id/turn-down": () => turned.answer,
      "GET /api/recipes": page([rice]),
      "POST /api/meal-plan/picks": pick(rice, false),
    });
    const { user } = renderApp("/plan");
    await user.click(await screen.findByRole("button", { name: "Another" }));
    await user.type(screen.getByRole("combobox", { name: "Search recipes" }), "rice");
    await user.click(await screen.findByRole("button", { name: "Add Rice to picks" }));
    const list = screen.getByRole("list", { name: "This week's picks", hidden: true });
    expect(await within(list).findByText("Rice")).toBeInTheDocument();
    turned.release();

    expect(await screen.findByRole("link", { name: "Taco" })).toBeVisible();
    expect(within(list).getByText("Rice")).toBeInTheDocument();
    expect(backend.requestsTo("POST /api/meal-plan/picks")).toHaveLength(1);
  });

  it("do not carry one week's failure over to the next", async () => {
    mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/meal-plan/picks": [pick(soup)],
      "GET /api/meal-plan/suggestions": SUGGESTIONS,
      "POST /api/meal-plan/picks/:id/turn-down": new HttpError(503, "Server is restarting"),
    });
    const { user } = renderApp("/plan");
    await user.click(await screen.findByRole("button", { name: "Another" }));
    expect(await screen.findByText("Server is restarting")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.queryByText("Server is restarting")).not.toBeInTheDocument();
  });
});

describe("suggesting", () => {
  it("asks once on a phone, however often it is pressed", async () => {
    setViewportWidth(375);
    const suggested = held([pick(soup)]);
    const backend = mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/meal-plan/picks": [],
      "GET /api/meal-plan/suggestions": SUGGESTIONS,
      "POST /api/meal-plan/suggestions": () => suggested.answer,
    });
    const { user } = renderApp("/plan");
    await user.dblClick(await screen.findByRole("button", { name: "Suggest dinners" }));
    suggested.release();
    expect(await screen.findByRole("link", { name: "Soup" })).toBeVisible();
    expect(backend.requestsTo("POST /api/meal-plan/suggestions")).toHaveLength(1);
  });

  it("leaves the next week free to suggest while this week's is still asked", async () => {
    const first = held([pick(soup)]);
    const backend = mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/meal-plan/picks": [],
      "GET /api/meal-plan/suggestions": SUGGESTIONS,
      "POST /api/meal-plan/suggestions": (req: MockRequest) =>
        (req.body as { week_start: string }).week_start === "2026-07-27"
          ? first.answer
          : [pick(taco)],
    });
    const { user } = renderApp("/plan");
    await user.click(await screen.findByRole("button", { name: "Suggest dinners" }));
    await user.click(screen.getByRole("button", { name: "Next week" }));
    await user.click(await screen.findByRole("button", { name: "Suggest dinners" }));

    expect(await screen.findByRole("link", { name: "Taco" })).toBeVisible();
    expect(backend.requestsTo("POST /api/meal-plan/suggestions")).toHaveLength(2);
    first.release();
  });

  it("lets go of a suggestion being placed once a different week replaces it", async () => {
    mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/meal-plan/picks": [pick(soup)],
      "GET /api/meal-plan/suggestions": SUGGESTIONS,
      "POST /api/meal-plan/suggestions": [pick(taco)],
    });
    const { user } = renderApp("/plan");
    await user.click(await screen.findByRole("button", { name: "Add to plan" }));
    await user.click(screen.getByRole("button", { name: "Suggest a different week" }));
    expect(await screen.findByRole("link", { name: "Taco" })).toBeVisible();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "Add to plan" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("drops a suggestion on one night only while it is being added", async () => {
    const added = held(plannedMeal({ plan_date: "2026-07-30", recipe: soup }));
    const backend = mockBackend({
      "GET /api/meal-plan": [],
      "GET /api/meal-plan/picks": [pick(soup)],
      "GET /api/meal-plan/suggestions": SUGGESTIONS,
      "POST /api/meal-plan": () => added.answer,
    });
    renderApp("/plan");
    const card = (await screen.findByRole("link", { name: "Soup" })).closest("article")!;
    const types: string[] = [];
    const dataTransfer = { setData: (t: string) => types.push(t), types, setDragImage: () => {} };
    for (const day of [3, 4]) {
      fireEvent.dragStart(card, { dataTransfer });
      fireEvent.drop(cell("dinner", day), { dataTransfer });
    }
    await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).not.toHaveLength(0));
    expect(card).toHaveAttribute("draggable", "false");
    added.release();
    await waitFor(() => expect(backend.requestsTo("GET /api/meal-plan").length).toBeGreaterThan(1));
    expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1);
  });
});

describe("a folded day", () => {
  it("counts the meals that the view or the labels leave out", async () => {
    setViewportWidth(375);
    localStorage.setItem("plan-view", "dinner");
    mockBackend({
      "GET /api/labels": [{ ...kids, meals: 1 }],
      "GET /api/meal-plan": [
        plannedMeal({ plan_date: "2026-07-27", meal: "lunch", recipe: soup, labels: [kids] }),
        plannedMeal({ plan_date: "2026-07-28", recipe: curry }),
      ],
    });
    renderApp("/plan?label=2&unlabelled=0");
    expect(await screen.findByRole("button", { name: "Mon · 1 meal not shown" })).toBeVisible();
    expect(screen.getByText("Labels: Kids")).toBeVisible();
  });
});
