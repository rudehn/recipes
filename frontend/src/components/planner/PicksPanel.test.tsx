import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PlannedMeal } from "../../api";
import { HttpError, mockBackend } from "../../test/backend";
import { page, plannedMeal, recipeSummary } from "../../test/fixtures";
import { renderInRouter } from "../../test/render";
import { PicksPanel } from "./PicksPanel";
import { PLACING_TYPE, placedDays, type Placing } from "./placing";

const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
const bread = recipeSummary({ id: 6, title: "Banana bread" });
const WEEK = "2026-07-27";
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

/** The panel with the page's half of placing: it holds what the panel asks for. */
function renderPanel({ meals = [] }: { meals?: PlannedMeal[] } = {}) {
  const onPlacing = vi.fn();
  const onDrag = vi.fn();
  function Page() {
    const [placing, setPlacing] = useState<Placing | null>(null);
    return (
      <PicksPanel
        week={WEEK}
        meals={meals}
        placing={placing}
        onPlacing={(next) => {
          onPlacing(next);
          setPlacing(next);
        }}
        onDrag={onDrag}
      />
    );
  }
  const rendered = renderInRouter(<Page />);
  return { ...rendered, onPlacing, onDrag };
}

const picks = () => screen.getByRole("list", { name: "This week's picks" });
const searchBox = () =>
  screen.getByRole("combobox", { name: "Search recipes" });

afterEach(() => vi.restoreAllMocks());

describe("PicksPanel", () => {
  it("asks for no recipes until there is a search", async () => {
    const backend = mockBackend({ "GET /api/meal-plan/picks": [pick()] });
    renderPanel();

    expect(
      await within(picks()).findByText("Weeknight chicken curry"),
    ).toBeVisible();
    expect(backend.requestsTo("GET /api/recipes")).toHaveLength(0);
    expect(
      screen.queryByRole("list", { name: "Search results" }),
    ).not.toBeInTheDocument();
  });

  it("says how to start when the week has no picks", async () => {
    mockBackend({ "GET /api/meal-plan/picks": [] });
    renderPanel();

    expect(
      await screen.findByText(/Search for a recipe and press \+/),
    ).toBeVisible();
  });

  it("marks a result already picked instead of offering it again", async () => {
    mockBackend({
      "GET /api/meal-plan/picks": [pick(curry)],
      "GET /api/recipes": page([curry, bread]),
    });
    const { user } = renderPanel();
    await within(picks()).findByText("Weeknight chicken curry");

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
    await screen.findByText(/Search for a recipe/);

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

    const chosen = await within(picks()).findByRole("button", {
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
      await within(picks()).findByText("Weeknight chicken curry")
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
      await within(picks()).findByText("Weeknight chicken curry"),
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

      expect(
        await screen.findByRole("button", { name: "Every night has a dinner" }),
      ).toBeDisabled();
    });

    it("offers nothing for a week that is over", async () => {
      mockBackend({
        "GET /api/meal-plan/picks": [pick(curry)],
        "GET /api/meal-plan/suggestions": notes(0, {}, false),
      });
      renderPanel();

      await within(picks()).findByText("Weeknight chicken curry");
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: /Suggest/ })).toBeNull(),
      );
      expect(
        screen.queryByRole("button", { name: "Every night has a dinner" }),
      ).toBeNull();
    });

    it("suggests for the week from today, and shows what came back", async () => {
      vi.useFakeTimers({
        toFake: ["Date"],
        now: new Date(2026, 6, 25, 20, 30),
      });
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

      expect(await within(picks()).findByText("Miso salmon")).toBeVisible();
      expect(within(picks()).getByText("Banana bread")).toBeVisible();
      expect(
        backend.requestsTo("POST /api/meal-plan/suggestions")[0].body,
      ).toEqual({
        week_start: WEEK,
        today: "2026-07-25",
      });
      vi.useRealTimers();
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

      const row = (await within(picks()).findByText("Miso salmon")).closest(
        "li",
      )!;
      expect(await within(row).findByText("est. $8.94")).toBeVisible();
      expect(
        within(row).getByText("green onion, also in Beef Ramen"),
      ).toBeVisible();
      expect(within(row).getByText("not planned before")).toBeVisible();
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
      await within(picks()).findByText("not planned before");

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
        await within(picks()).findByRole("button", {
          name: "Remove Miso salmon from picks",
        }),
      ).toBeVisible();
      expect(within(picks()).queryByText("not planned before")).toBeNull();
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

      await within(picks()).findByText("Miso salmon");
      expect(screen.queryByText(/dinners? to suggest/)).toBeNull();
    });

    it("keeps a placed suggestion's reasons out of the way", async () => {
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
      renderPanel({ meals: [plannedMeal({ recipe: salmon })] });

      const row = (await within(picks()).findByText("Miso salmon")).closest(
        "li",
      )!;
      expect(await within(row).findByText("Mon")).toBeVisible();
      await new Promise((r) => setTimeout(r, 50));
      expect(within(row).queryByText("not planned before")).toBeNull();
      expect(
        within(row).getByRole("button", {
          name: "Remove Miso salmon from picks",
        }),
      ).toBeVisible();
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

      const figure = await within(picks()).findByText("est. $8.49+");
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

      await user.click(
        await screen.findByRole("button", {
          name: "Not this week: Miso salmon",
        }),
      );
      expect(await within(picks()).findByText("Banana bread")).toBeVisible();
      expect(within(picks()).queryByText("Miso salmon")).toBeNull();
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
      const onPlacing = vi.fn();
      const { rerender } = renderInRouter(
        <PicksPanel
          week={WEEK}
          meals={[]}
          placing={null}
          onPlacing={onPlacing}
        />,
      );
      await waitFor(() =>
        expect(
          backend.requestsTo("GET /api/meal-plan/suggestions"),
        ).toHaveLength(1),
      );

      rerender(
        <MemoryRouter>
          <PicksPanel
            week={WEEK}
            meals={[plannedMeal({ recipe: salmon })]}
            placing={null}
            onPlacing={onPlacing}
          />
        </MemoryRouter>,
      );

      await waitFor(() =>
        expect(
          backend.requestsTo("GET /api/meal-plan/suggestions"),
        ).toHaveLength(2),
      );
    });
  });
});
