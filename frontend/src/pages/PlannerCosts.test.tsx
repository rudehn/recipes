/**
 * What the planned week costs, by day, by meal and in all.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { mockBackend, type MockRequest } from "../test/backend";
import { plannedMeal, page, planCost, recipeSummary } from "../test/fixtures";
import { cell, onWednesday } from "../test/planner";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

onWednesday();

describe("PlannerPage", () => {
  describe("what the week costs", () => {
    it("shows what cooking the week costs against what shopping for it costs", async () => {
      // Two numbers on purpose: cooking prices the share of each package the
      // meals use, shopping prices whole packages, and the gap is the pantry
      // surplus.
      mockBackend({
        "GET /api/meal-plan": [plannedMeal()],
        "GET /api/meal-plan/cost": planCost({
          total: 61.2,
          priced: 40,
          total_lines: 44,
          days: [{ plan_date: "2026-07-27", total: 61.2, priced: 40, total_lines: 44 }],
          grocery_total: 84.1,
        }),
      });
      renderApp("/plan");

      expect((await screen.findByText("$61.20")).closest("p")).toHaveTextContent(
        "est. $61.20 to cook, 40 of 44 lines priced$84.10 left to shop, in whole packages",
      );
    });

    it("prices the shop from today in this week, and from the Monday in any other", async () => {
      // The list opens from today, so the figure must be for the same days (ADR 15).
      const backend = mockBackend({
        "GET /api/meal-plan": [],
        "GET /api/meal-plan/cost": null,
      });
      const { user } = renderApp("/plan");
      const asked = () =>
        backend.requestsTo("GET /api/meal-plan/cost").map((r) => r.searchParams.toString());
      await waitFor(() =>
        expect(asked()).toEqual(["start=2026-07-27&end=2026-08-02&shop_start=2026-07-29"]),
      );

      await user.click(screen.getByRole("button", { name: "Next week" }));
      await waitFor(() =>
        expect(asked().at(-1)).toBe("start=2026-08-03&end=2026-08-09&shop_start=2026-08-03"),
      );

      await user.click(screen.getByRole("button", { name: "Previous week" }));
      await user.click(screen.getByRole("button", { name: "Previous week" }));
      await waitFor(() =>
        expect(asked().at(-1)).toBe("start=2026-07-20&end=2026-07-26&shop_start=2026-07-20"),
      );
    });

    it("asks again when a meal is added, since the answer changed", async () => {
      const backend = mockBackend({
        "GET /api/meal-plan": [],
        "GET /api/meal-plan/cost": null,
        "GET /api/recipes": page([recipeSummary({ id: 5, title: "Weeknight chicken curry" })]),
        "GET /api/recipes/tags": [],
        "POST /api/meal-plan": plannedMeal({
          recipe: recipeSummary({ id: 5, title: "Weeknight chicken curry" }),
        }),
      });
      const { user } = renderApp("/plan");
      await waitFor(() => expect(backend.requestsTo("GET /api/meal-plan/cost")).toHaveLength(1));

      await user.click(await within(cell("dinner", 0)).findByRole("button", { name: /^Add dinner/ }));
      await user.click(await screen.findByRole("button", { name: /Weeknight chicken curry/ }));

      await waitFor(() =>
        expect(backend.requestsTo("GET /api/meal-plan/cost").length).toBeGreaterThan(1),
      );
    });

    it("looks like the ordinary planner without pricing", async () => {
      const backend = mockBackend({
        "GET /api/meal-plan": [plannedMeal()],
        "GET /api/meal-plan/cost": null,
      });
      renderApp("/plan");

      await screen.findByText("Weeknight chicken curry");
      await waitFor(() => expect(backend.requestsTo("GET /api/meal-plan/cost")).toHaveLength(1));
      expect(screen.queryByText(/to cook/)).not.toBeInTheDocument();
      expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    });

    /** The head of one day's column. */
    function dayHead(dayIndex: number): HTMLElement {
      return document.querySelectorAll<HTMLElement>("[data-day]")[dayIndex];
    }

    it("heads each day with what its meals cost", async () => {
      mockBackend({
        "GET /api/meal-plan": [plannedMeal({ entry_id: 3, plan_date: "2026-07-27" })],
        "GET /api/meal-plan/cost": planCost({
          days: [{ plan_date: "2026-07-27", total: 12.4, priced: 4, total_lines: 4 }],
          entries: [{ key: "e3", total: 12.4, priced: 4, total_lines: 4 }],
        }),
      });
      renderApp("/plan");

      expect(
        await within(dayHead(0)).findByRole("img", { name: "$12.40, 4 of 4 ingredients priced" }),
      ).toHaveTextContent(/^\$12\.40$/);
      expect(dayHead(1)).not.toHaveTextContent("$");
    });

    it("says a day with unpriced ingredients costs at least its figure", async () => {
      // A plus rather than a bare number: the figure is a floor, and read
      // plain it would claim to be the whole.
      mockBackend({
        "GET /api/meal-plan": [plannedMeal({ entry_id: 3, plan_date: "2026-07-28" })],
        "GET /api/meal-plan/cost": planCost({
          days: [{ plan_date: "2026-07-28", total: 6.2, priced: 9, total_lines: 11 }],
          entries: [{ key: "e3", total: 6.2, priced: 9, total_lines: 11 }],
        }),
      });
      renderApp("/plan");

      const figure = await within(dayHead(1)).findByRole("img", {
        name: "at least $6.20, 9 of 11 ingredients priced",
      });
      expect(figure).toHaveTextContent(/^\$6\.20\+$/);
      expect(figure).toHaveAttribute("title", "at least $6.20, 9 of 11 ingredients priced");
    });

    it("puts each meal's cost on the line with its servings in its controls", async () => {
      mockBackend({
        "GET /api/meal-plan": [
          plannedMeal({ entry_id: 3, plan_date: "2026-07-27", meal: "breakfast" }),
          plannedMeal({ entry_id: 4, plan_date: "2026-07-27", meal: "dinner" }),
        ],
        "GET /api/meal-plan/cost": planCost({
          days: [{ plan_date: "2026-07-27", total: 9.1, priced: 7, total_lines: 9 }],
          entries: [
            { key: "e3", total: 2.9, priced: 3, total_lines: 3 },
            { key: "e4", total: 6.2, priced: 4, total_lines: 6 },
          ],
        }),
      });
      const { user } = renderApp("/plan");

      for (const [meal, figure] of [
        ["breakfast", "$2.90, 3 of 3 ingredients priced"],
        ["dinner", "at least $6.20, 4 of 6 ingredients priced"],
      ] as const) {
        await user.click(await within(cell(meal, 0)).findByRole("button", { name: /^Actions/ }));
        const controls = await screen.findByRole("dialog", { name: `Monday ${meal}` });
        expect(within(controls).getByRole("img", { name: figure })).toBeVisible();
        expect(within(controls).getByRole("button", { name: "More servings" })).toBeVisible();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      }
    });

    it("still costs a meal whose recipe has no serving count", async () => {
      mockBackend({
        "GET /api/meal-plan": [
          plannedMeal({ entry_id: 3, plan_date: "2026-07-27", recipe: recipeSummary({ servings: null }) }),
        ],
        "GET /api/meal-plan/cost": planCost({
          days: [{ plan_date: "2026-07-27", total: 3.1, priced: 2, total_lines: 2 }],
          entries: [{ key: "e3", total: 3.1, priced: 2, total_lines: 2 }],
        }),
      });
      const { user } = renderApp("/plan");
      await user.click(await within(cell("dinner", 0)).findByRole("button", { name: /^Actions/ }));

      const controls = await screen.findByRole("dialog", { name: "Monday dinner" });
      expect(
        await within(controls).findByRole("img", { name: "$3.10, 2 of 2 ingredients priced" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "More servings" })).not.toBeInTheDocument();
    });

    it("shows no figure for a meal or a day with nothing priced", async () => {
      // Any number there would be invented.
      const backend = mockBackend({
        "GET /api/meal-plan": [plannedMeal({ entry_id: 3, plan_date: "2026-07-27" })],
        "GET /api/meal-plan/cost": planCost({
          total: 0,
          priced: 0,
          total_lines: 5,
          days: [{ plan_date: "2026-07-27", total: 0, priced: 0, total_lines: 5 }],
          entries: [{ key: "e3", total: 0, priced: 0, total_lines: 5 }],
        }),
      });
      renderApp("/plan");

      await screen.findByText("Weeknight chicken curry");
      await waitFor(() => expect(backend.requestsTo("GET /api/meal-plan/cost")).toHaveLength(1));
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
    });

    it("follows a changed serving count once the cost comes back", async () => {
      const recipe = recipeSummary({ servings: 4 });
      let stored: number | null = null;
      mockBackend({
        "GET /api/meal-plan": () => [
          plannedMeal({ entry_id: 3, plan_date: "2026-07-27", servings: stored, recipe }),
        ],
        "PATCH /api/meal-plan/:id": (req: MockRequest) => {
          stored = (req.body as { servings: number | null }).servings;
          return plannedMeal({ entry_id: 3, plan_date: "2026-07-27", servings: stored, recipe });
        },
        // A dollar a serving, so the figure says which count it was priced at.
        "GET /api/meal-plan/cost": () => {
          const total = stored ?? 4;
          return planCost({
            days: [{ plan_date: "2026-07-27", total, priced: 2, total_lines: 2 }],
            entries: [{ key: "e3", total, priced: 2, total_lines: 2 }],
          });
        },
      });
      const { user } = renderApp("/plan");
      await within(dayHead(0)).findByRole("img", { name: "$4.00, 2 of 2 ingredients priced" });

      await user.click(within(cell("dinner", 0)).getByRole("button", { name: /^Actions/ }));
      await user.click(await screen.findByRole("button", { name: "More servings" }));

      expect(
        await within(dayHead(0)).findByRole("img", {
          name: "$5.00, 2 of 2 ingredients priced",
        }),
      ).toBeInTheDocument();
    });

    it("costs each day and meal in the agenda too", async () => {
      setViewportWidth(375);
      mockBackend({
        "GET /api/meal-plan": [plannedMeal({ entry_id: 3, plan_date: "2026-07-29" })],
        "GET /api/meal-plan/cost": planCost({
          days: [{ plan_date: "2026-07-29", total: 6.2, priced: 9, total_lines: 11 }],
          entries: [{ key: "e3", total: 6.2, priced: 9, total_lines: 11 }],
        }),
      });
      renderApp("/plan");

      // Wednesday, the third day, and today. With one meal its figure is the
      // day's, and is said once.
      await screen.findByText("Weeknight chicken curry");
      const wednesday = document.querySelectorAll<HTMLElement>("li[data-day]")[2];
      expect(within(wednesday).getByRole("heading", { level: 2 })).toHaveTextContent("Today · Jul 29");
      expect(
        await within(wednesday).findByRole("img", {
          name: "at least $6.20, 9 of 11 ingredients priced",
        }),
      ).toHaveTextContent("$6.20+");
    });

    it("adds up a day of several meals in the agenda", async () => {
      setViewportWidth(375);
      mockBackend({
        "GET /api/meal-plan": [
          plannedMeal({ entry_id: 3, plan_date: "2026-07-29", meal: "lunch" }),
          plannedMeal({ entry_id: 4, plan_date: "2026-07-29" }),
        ],
        "GET /api/meal-plan/cost": planCost({
          days: [{ plan_date: "2026-07-29", total: 9.1, priced: 7, total_lines: 7 }],
          entries: [
            { key: "e3", total: 2.9, priced: 3, total_lines: 3 },
            { key: "e4", total: 6.2, priced: 4, total_lines: 4 },
          ],
        }),
      });
      renderApp("/plan");
      const figure = await screen.findByRole("img", { name: "$9.10, 7 of 7 ingredients priced" });
      expect(figure.closest("h2")).toHaveTextContent(/^Today · Jul 29\$9\.10$/);
    });
  });
});
