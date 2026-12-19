import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlannedMeal } from "../../api";
import { HttpError, mockBackend } from "../../test/backend";
import { page, plannedMeal, recipeSummary } from "../../test/fixtures";
import { renderInRouter } from "../../test/render";
import { PicksPanel } from "./PicksPanel";
import { PLACING_TYPE, placedDays, type Placing } from "./placing";
import { SuggestionCard } from "./SuggestionCard";
import { useWeekPicks } from "./useWeekPicks";

const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
const bread = recipeSummary({ id: 6, title: "Banana bread" });
const WEEK = "2026-07-27";
const TODAY = "2026-07-27";
const pick = (recipe = curry, suggested = false) => ({
  id: recipe.id + 100,
  week_start: WEEK,
  recipe,
  suggested,
});
const salmon = recipeSummary({ id: 7, title: "Miso salmon" });
const notes = (
  open_nights = 7,
  byPick: Record<number, unknown> = {},
  offered = true,
) => ({
  offered,
  open_nights,
  notes: byPick,
});

/**
 * The panel as the page has it: the week's picks read for it, what it asks to
 * place held for it, and the meals it was given until `setMeals` changes them.
 */
function renderPanel({ meals = [] }: { meals?: PlannedMeal[] } = {}) {
  const onPlacing = vi.fn();
  const onDrag = vi.fn();
  let setMeals: (meals: PlannedMeal[]) => void = () => {};
  function Page() {
    const [placing, setPlacing] = useState<Placing | null>(null);
    const [shown, setShown] = useState(meals);
    setMeals = setShown;
    const week = useWeekPicks(WEEK, shown, TODAY);
    const [next] = week.waiting;
    return (
      <PicksPanel
        picks={week}
        meals={shown}
        placing={placing}
        onPlacing={(p) => {
          onPlacing(p);
          setPlacing(p);
        }}
        onDrag={onDrag}
        suggestion={
          next && (
            <SuggestionCard
              pick={next}
              note={week.noteOf(next)}
              nights={3}
              placing={false}
              adding={false}
              choosing={week.turning}
              onAdd={() => {}}
              onAnother={() => void week.turnDown(next)}
              onDrag={onDrag}
            />
          )
        }
      />
    );
  }
  const rendered = renderInRouter(<Page />);
  return { ...rendered, onPlacing, onDrag, setMeals: (m: PlannedMeal[]) => act(() => setMeals(m)) };
}

const picks = () => screen.getByRole("list", { name: "This week's picks" });
/** The suggestion shown above the picks. */
const card = () => screen.findByRole("region", { name: "Suggestion for 3 open nights" });
const searchBox = () =>
  screen.getByRole("combobox", { name: "Search recipes" });

afterEach(() => vi.restoreAllMocks());

describe("PicksPanel", () => {
  it("asks for no recipes until there is a search", async () => {
    const backend = mockBackend({ "GET /api/meal-plan/picks": [pick()] });
    renderPanel();

    // Open on its own, for a pick still to be put on a day.
    expect(await screen.findByText("Weeknight chicken curry")).toBeVisible();
    expect(backend.requestsTo("GET /api/recipes")).toHaveLength(0);
    expect(
      screen.queryByRole("list", { name: "Search results" }),
    ).not.toBeInTheDocument();
  });

  it("says how to start when the week has no picks", async () => {
    mockBackend({ "GET /api/meal-plan/picks": [] });
    const { user } = renderPanel();

    await user.click(await screen.findByRole("button", { name: "This week's picks, none yet" }));
    expect(await screen.findByText(/Find a recipe and press \+/)).toBeVisible();
  });

  it("folds the picks away once each is on the plan, and counts them", async () => {
    mockBackend({ "GET /api/meal-plan/picks": [pick(curry), pick(bread)] });
    const { user } = renderPanel({
      meals: [plannedMeal({ recipe: curry }), plannedMeal({ entry_id: 2, recipe: bread })],
    });

    const toggle = await screen.findByRole("button", { name: "This week's picks, 2 planned" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "This week's picks" })).not.toBeInTheDocument();
    await user.click(toggle);
    expect(within(picks()).getByText("Banana bread")).toBeVisible();
  });

  it("marks a result already picked instead of offering it again", async () => {
    mockBackend({
      "GET /api/meal-plan/picks": [pick(curry)],
      "GET /api/recipes": page([curry, bread]),
    });
    const { user } = renderPanel();
    await screen.findByText("Weeknight chicken curry");

    await user.type(searchBox(), "b");
    const results = await screen.findByRole("list", { name: "Search results" });

    expect(
      await within(results).findByRole("button", {
        name: "Add Banana bread to picks",
      }),
    ).toBeVisible();
    expect(
      within(results).queryByRole("button", {
        name: "Add Weeknight chicken curry to picks",
      }),
    ).not.toBeInTheDocument();
    expect(within(results).getByTitle("In this week's picks")).toBeVisible();
  });

  it("removes a pick without touching the plan", async () => {
    const backend = mockBackend({
      "GET /api/meal-plan/picks": [pick(curry), pick(bread)],
      "DELETE /api/meal-plan/picks/:id": undefined,
    });
    const { user } = renderPanel();

    await user.click(
      await screen.findByRole("button", {
        name: "Remove Weeknight chicken curry from picks",
      }),
    );

    await waitFor(() =>
      expect(
        within(picks()).queryByText("Weeknight chicken curry"),
      ).not.toBeInTheDocument(),
    );
    expect(within(picks()).getByText("Banana bread")).toBeVisible();
    expect(
      backend.requestsTo("DELETE /api/meal-plan/picks/:id")[0].params.id,
    ).toBe("105");
    // Reading the week's suggestions aside, nothing but the pick is touched.
    expect(
      backend.requests
        .map((r) => `${r.method} ${r.path}`)
        .filter((r) => r !== "GET /api/meal-plan/suggestions"),
    ).toEqual(["GET /api/meal-plan/picks", "DELETE /api/meal-plan/picks/105"]);
  });

  it("says so when a pick could not be added", async () => {
    mockBackend({
      "GET /api/meal-plan/picks": [],
      "GET /api/recipes": page([bread]),
      "POST /api/meal-plan/picks": new HttpError(500, "The server is down."),
    });
    const { user } = renderPanel();
    await screen.findByRole("button", { name: /none yet$/ });

    await user.type(searchBox(), "bread");
    await user.click(
      await screen.findByRole("button", { name: "Add Banana bread to picks" }),
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The server is down.",
    );
  });

  it("presses a pick or a result to place it, and again to stop", async () => {
    mockBackend({
      "GET /api/meal-plan/picks": [pick(curry)],
      "GET /api/recipes": page([bread]),
    });
    const { user, onPlacing } = renderPanel();

    const chosen = await screen.findByRole("button", {
      name: /^Weeknight chicken curry/,
    });
    await user.click(chosen);
    expect(onPlacing).toHaveBeenLastCalledWith({
      kind: "recipe",
      recipe: curry,
    });
    expect(chosen).toHaveAttribute("aria-pressed", "true");

    await user.type(searchBox(), "bread");
    const results = await screen.findByRole("list", { name: "Search results" });
    await user.click(
      await within(results).findByRole("button", { name: /^Banana bread/ }),
    );
    expect(onPlacing).toHaveBeenLastCalledWith({
      kind: "recipe",
      recipe: bread,
    });
    expect(chosen).toHaveAttribute("aria-pressed", "false");

    await user.click(
      within(results).getByRole("button", { name: /^Banana bread/ }),
    );
    expect(onPlacing).toHaveBeenLastCalledWith(null);
  });

  it("drags a pick or a result whole, giving the browser its title and the planner's mark", async () => {
    mockBackend({
      "GET /api/meal-plan/picks": [pick(curry)],
      "GET /api/recipes": page([bread]),
    });
    const { user, onDrag } = renderPanel();
    const dataTransfer = { effectAllowed: "all", setData: vi.fn() };

    const row = (
      await screen.findByText("Weeknight chicken curry")
    ).closest("li")!;
    expect(row).toHaveAttribute("draggable", "true");
    fireEvent.dragStart(row, { dataTransfer });
    expect(onDrag).toHaveBeenLastCalledWith({ kind: "recipe", recipe: curry });
    expect(dataTransfer.setData).toHaveBeenCalledWith(
      "text/plain",
      "Weeknight chicken curry",
    );
    expect(dataTransfer.setData).toHaveBeenCalledWith(PLACING_TYPE, "recipe");
    expect(dataTransfer.effectAllowed).toBe("copy");
    fireEvent.dragEnd(row, { dataTransfer });
    expect(onDrag).toHaveBeenLastCalledWith(null);

    await user.type(searchBox(), "bread");
    const results = await screen.findByRole("list", { name: "Search results" });
    fireEvent.dragStart(
      within(results).getByText("Banana bread").closest("li")!,
      { dataTransfer },
    );
    expect(onDrag).toHaveBeenLastCalledWith({ kind: "recipe", recipe: bread });
  });

  it("picks a recipe chosen from the suggestions, rather than leaving the planner", async () => {
    const backend = mockBackend({
      "GET /api/meal-plan/picks": [],
      "GET /api/recipes": page([curry]),
      "GET /api/recipes/suggest": {
        ingredients: [],
        tags: [],
        recipes: [{ id: 5, title: curry.title }],
      },
      "POST /api/meal-plan/picks": pick(),
    });
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    const { user } = renderPanel();

    await user.type(searchBox(), "curry");
    await user.click(
      await screen.findByRole("option", { name: "Weeknight chicken curry" }),
    );

    await waitFor(() =>
      expect(backend.requestsTo("POST /api/meal-plan/picks")).toHaveLength(1),
    );
    expect(backend.requestsTo("POST /api/meal-plan/picks")[0].body).toEqual({
      week_start: WEEK,
      recipe_id: 5,
    });
    expect(
      await screen.findByRole("button", { name: "Remove Weeknight chicken curry from picks" }),
    ).toBeVisible();
    expect(open).not.toHaveBeenCalled();
  });
});

describe("placedDays", () => {
  it("names each day a recipe is on once, in week order", () => {
    const meals = [
      plannedMeal({ plan_date: "2026-08-02", recipe: curry }),
      plannedMeal({ plan_date: "2026-07-28", recipe: curry, meal: "lunch" }),
      plannedMeal({ plan_date: "2026-07-28", recipe: curry }),
      plannedMeal({ plan_date: "2026-07-29", recipe: bread }),
    ];

    expect(placedDays(curry.id, meals)).toEqual(["Tue", "Sun"]);
    expect(placedDays(99, meals)).toEqual([]);
  });

  describe("suggesting dinners", () => {
    it("offers to suggest dinners for a week without suggestions", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(curry)],
        "GET /api/meal-plan/suggestions": notes(6),
      });
      renderPanel();

      expect(
        await screen.findByRole("button", { name: "Suggest dinners" }),
      ).toBeEnabled();
    });

    it("offers a different week once there are suggestions", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(salmon, true)],
        "GET /api/meal-plan/suggestions": notes(7),
      });
      renderPanel();

      expect(
        await screen.findByRole("button", { name: "Suggest a different week" }),
      ).toBeEnabled();
    });

    it("says every night has a dinner when none is open", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [],
        "GET /api/meal-plan/suggestions": notes(0),
      });
      renderPanel();

      expect(await screen.findByText("Every night has a dinner")).toBeVisible();
      expect(screen.queryByRole("button", { name: /Suggest/ })).toBeNull();
    });

    it("says the picks cover the nights that are still open", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(curry)],
        "GET /api/meal-plan/suggestions": notes(0),
      });
      renderPanel();

      expect(await screen.findByText("Your picks cover the open nights")).toBeVisible();
    });

    it("offers nothing for a week that is over", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(curry)],
        "GET /api/meal-plan/suggestions": notes(0, {}, false),
      });
      renderPanel();

      await screen.findByText("Weeknight chicken curry");
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: /Suggest/ })).toBeNull(),
      );
      expect(screen.queryByText(/dinner$|open nights$/)).toBeNull();
    });

    it("suggests for the week from today, and shows what came back", async () => {
      const backend = mockBackend({
        "GET /api/meal-plan/picks": [],
        "GET /api/meal-plan/suggestions": notes(7),
        "POST /api/meal-plan/suggestions": [
          pick(salmon, true),
          pick(bread, true),
        ],
      });
      const { user } = renderPanel();

      await user.click(
        await screen.findByRole("button", { name: "Suggest dinners" }),
      );

      // The next of them, and the rest wait their turn rather than fill the list.
      expect(within(await card()).getByText("Miso salmon")).toBeVisible();
      expect(screen.queryByText("Banana bread")).toBeNull();
      expect(
        backend.requestsTo("POST /api/meal-plan/suggestions")[0].body,
      ).toEqual({
        week_start: WEEK,
        today: TODAY,
      });
    });

    it("shows a suggestion's cost and reasons, and none on a pick of your own", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(curry), pick(salmon, true)],
        "GET /api/meal-plan/suggestions": notes(5, {
          [salmon.id + 100]: {
            cost: 8.94,
            priced: 6,
            total_lines: 6,
            reasons: [
              { kind: "share", text: "green onion, also in Beef Ramen" },
              { kind: "fresh", text: "not planned before" },
            ],
          },
        }),
      });
      renderPanel();

      expect(await screen.findByText(/est\. \$8\.94/)).toBeVisible();
      expect(await card()).toHaveTextContent(
        /est\. \$8\.94\s*· green onion, also in Beef Ramen\s*· not planned before/,
      );
      const mine = within(picks())
        .getByText("Weeknight chicken curry")
        .closest("li")!;
      expect(within(mine).queryByText(/est\./)).toBeNull();
    });

    it("makes a suggestion yours when it is added from the search", async () => {
      const backend = mockBackend({
        "GET /api/meal-plan/picks": [pick(salmon, true)],
        "GET /api/meal-plan/suggestions": notes(7, {
          [salmon.id + 100]: {
            cost: 8.94,
            priced: 6,
            total_lines: 6,
            reasons: [{ kind: "fresh", text: "not planned before" }],
          },
        }),
        "GET /api/recipes": page([salmon]),
        "POST /api/meal-plan/picks": pick(salmon, false),
      });
      const { user } = renderPanel();
      await screen.findByText(/not planned before/);

      await user.type(searchBox(), "salmon");
      const results = await screen.findByRole("list", {
        name: "Search results",
      });
      await user.click(
        await within(results).findByRole("button", {
          name: "Add Miso salmon to picks",
        }),
      );

      expect(
        await screen.findByRole("button", {
          name: "Remove Miso salmon from picks",
        }),
      ).toBeVisible();
      expect(screen.queryByText(/not planned before/)).toBeNull();
      expect(backend.requestsTo("POST /api/meal-plan/picks")).toHaveLength(1);
    });

    it("says so when there were too few dinners to fill the week", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [],
        "GET /api/meal-plan/suggestions": notes(3),
        "POST /api/meal-plan/suggestions": [pick(salmon, true)],
      });
      const { user } = renderPanel();

      await user.click(
        await screen.findByRole("button", { name: "Suggest dinners" }),
      );

      expect(await screen.findByText(/Only 1 dinner to suggest/)).toBeVisible();
    });

    it("does not say the box ran short when the week was filled", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [],
        "GET /api/meal-plan/suggestions": notes(2),
        "POST /api/meal-plan/suggestions": [
          pick(salmon, true),
          pick(bread, true),
        ],
      });
      const { user } = renderPanel();

      await user.click(
        await screen.findByRole("button", { name: "Suggest dinners" }),
      );

      await card();
      expect(screen.queryByText(/dinners? to suggest/)).toBeNull();
    });

    it("lists a placed suggestion with the picks, without its reasons", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(salmon, true)],
        "GET /api/meal-plan/suggestions": notes(6, {
          [salmon.id + 100]: {
            cost: 8.94,
            priced: 6,
            total_lines: 6,
            reasons: [{ kind: "fresh", text: "not planned before" }],
          },
        }),
      });
      const { user } = renderPanel({ meals: [plannedMeal({ recipe: salmon })] });

      await user.click(await screen.findByRole("button", { name: /1 planned$/ }));
      const row = within(picks()).getByText("Miso salmon").closest("li")!;
      expect(within(row).getByText("Mon")).toBeVisible();
      expect(
        within(row).getByRole("button", { name: "Remove Miso salmon from picks" }),
      ).toBeVisible();
      expect(screen.queryByText(/not planned before/)).toBeNull();
      expect(screen.queryByRole("region", { name: /^Suggestion/ })).toBeNull();
    });

    it("marks a partly priced suggestion's cost as a floor, as the planner does", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(salmon, true)],
        "GET /api/meal-plan/suggestions": notes(6, {
          [salmon.id + 100]: {
            cost: 8.49,
            priced: 10,
            total_lines: 15,
            reasons: [],
          },
        }),
      });
      renderPanel();

      const figure = await screen.findByText("est. $8.49+");
      expect(figure).toHaveAttribute(
        "title",
        "at least $8.49, 10 of 15 ingredients priced",
      );
    });

    it("turns a suggestion down, and still removes a pick of your own", async () => {
      const backend = mockBackend({
        "GET /api/meal-plan/picks": [pick(curry), pick(salmon, true)],
        "GET /api/meal-plan/suggestions": notes(5),
        "POST /api/meal-plan/picks/:id/turn-down": [
          pick(curry),
          pick(bread, true),
        ],
        "DELETE /api/meal-plan/picks/:id": undefined,
      });
      const { user } = renderPanel();

      // Twice as fast as it can be answered is still once.
      await user.dblClick(await screen.findByRole("button", { name: "Another" }));
      expect(await screen.findByText("Banana bread")).toBeVisible();
      expect(screen.queryByText("Miso salmon")).toBeNull();
      expect(backend.requestsTo("POST /api/meal-plan/picks/:id/turn-down")).toHaveLength(1);
      expect(
        backend.requestsTo("POST /api/meal-plan/picks/:id/turn-down")[0].params
          .id,
      ).toBe("107");

      await user.click(
        screen.getByRole("button", {
          name: "Remove Weeknight chicken curry from picks",
        }),
      );
      expect(
        backend.requestsTo("DELETE /api/meal-plan/picks/:id")[0].params.id,
      ).toBe("105");
    });

    it("explains the week again once a meal is placed", async () => {
      const backend = mockBackend({
        "GET /api/meal-plan/picks": [pick(salmon, true)],
        "GET /api/meal-plan/suggestions": notes(7),
      });
      const { setMeals } = renderPanel();
      // Once as the page opens, and again with the picks in.
      await card();
      const asked = () => backend.requestsTo("GET /api/meal-plan/suggestions").length;
      await waitFor(() => expect(asked()).toBe(2));

      setMeals([plannedMeal({ recipe: salmon })]);
      await waitFor(() => expect(asked()).toBe(3));
    });
  });
});
