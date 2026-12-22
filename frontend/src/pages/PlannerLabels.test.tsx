/**
 * Labels on planned meals, and the label filter.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { mockBackend, type MockRequest } from "../test/backend";
import { plannedMeal, page, planCost, recipeSummary } from "../test/fixtures";
import { cell, onWednesday } from "../test/planner";
import { renderApp } from "../test/render";

onWednesday();

describe("PlannerPage", () => {
  describe("labels", () => {
    const dad = { id: 1, name: "Dad" };
    const kids = { id: 2, name: "Kids" };
    const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });

    it("shows a meal's labels after its title, and nothing for an unlabelled meal", async () => {
      mockBackend({
        "GET /api/labels": [],
        "GET /api/meal-plan": [
          plannedMeal({ plan_date: "2026-07-27", recipe: curry, labels: [dad, kids] }),
          plannedMeal({
            plan_date: "2026-07-28",
            recipe: recipeSummary({ id: 6, title: "Plain rice" }),
          }),
        ],
      });
      renderApp("/plan");
      await screen.findByText("Plain rice");

      const labelled = cell("dinner", 0);
      expect(within(labelled).getAllByRole("listitem").map((l) => l.textContent)).toEqual([
        "Dad",
        "Kids",
      ]);
      expect(within(cell("dinner", 1)).queryByRole("list")).not.toBeInTheDocument();
    });

    describe("the filter", () => {
      const labelRows = [
        { ...dad, meals: 1 },
        { ...kids, meals: 0 },
      ];
      const dadMeal = plannedMeal({
        plan_date: "2026-07-27",
        recipe: recipeSummary({ id: 5, title: "Dad curry" }),
        labels: [dad],
      });
      const kidsMeal = plannedMeal({
        plan_date: "2026-07-28",
        recipe: recipeSummary({ id: 6, title: "Kids pasta" }),
        labels: [kids],
      });
      const plainMeal = plannedMeal({
        plan_date: "2026-07-29",
        recipe: recipeSummary({ id: 7, title: "Plain rice" }),
      });

      /** Opens the label choices and gives them back. */
      async function openLabels(user: ReturnType<typeof renderApp>["user"], name = "Labels") {
        await user.click(await screen.findByRole("button", { name }));
        return screen.findByRole("dialog", { name: "Labels" });
      }

      it("shows no label choices until a label exists", async () => {
        mockBackend({ "GET /api/labels": [], "GET /api/meal-plan": [plainMeal] });
        renderApp("/plan");
        await screen.findByText("Plain rice");
        expect(screen.queryByRole("button", { name: /^Labels/ })).not.toBeInTheDocument();
      });

      it("dims unlabelled meals, hides other labels' and keeps the choice in the URL", async () => {
        mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [dadMeal, kidsMeal, plainMeal],
        });
        const { user } = renderApp("/plan");
        await screen.findByText("Plain rice");
        const choices = await openLabels(user);
        expect(within(choices).getByRole("radio", { name: "Everything" })).toBeChecked();

        await user.click(within(choices).getByRole("radio", { name: "Dad" }));
        // The button says which label's meals these are.
        expect(screen.getByRole("button", { name: "Labels: Dad", hidden: true })).toBeVisible();
        expect(screen.getByText("Dad curry")).toBeVisible();
        expect(screen.queryByText("Kids pasta")).not.toBeInTheDocument();
        const rice = screen.getByText("Plain rice");
        expect(rice.closest("article")).toHaveAttribute("data-dimmed");
        expect(screen.getByText("Dad curry").closest("article")).not.toHaveAttribute("data-dimmed");

        await user.click(screen.getByRole("checkbox", { name: "Include unlabelled meals" }));
        expect(screen.queryByText("Plain rice")).not.toBeInTheDocument();
      });

      it("keeps the filter across a reload", async () => {
        mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [dadMeal, kidsMeal, plainMeal],
        });
        const { user } = renderApp("/plan?label=1&unlabelled=0");
        // The choices wait on the labels request, which may land after the week.
        const choices = await openLabels(user, "Labels: Dad");
        expect(within(choices).getByRole("radio", { name: "Dad" })).toBeChecked();
        await screen.findByText("Dad curry");
        expect(screen.getByRole("checkbox", { name: "Include unlabelled meals" })).not.toBeChecked();
        expect(screen.queryByText("Plain rice")).not.toBeInTheDocument();
      });

      it("falls back to Everything when the label in the URL no longer exists", async () => {
        mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [dadMeal, kidsMeal],
        });
        renderApp("/plan?label=99");
        expect(await screen.findByRole("button", { name: "Labels" })).toBeVisible();
        expect(await screen.findByText("Kids pasta")).toBeVisible();
        expect(screen.getByText("Dad curry")).toBeVisible();
      });

      it("honours the URL's filter while the labels are still loading", async () => {
        let release!: () => void;
        const held = new Promise<void>((resolve) => (release = resolve));
        const backend = mockBackend({
          "GET /api/labels": async () => {
            await held;
            return labelRows;
          },
          "GET /api/meal-plan": [dadMeal, kidsMeal],
          "GET /api/recipes": page([recipeSummary({ id: 5, title: "Weeknight chicken curry" })]),
          "POST /api/meal-plan": plannedMeal({ recipe: curry }),
        });
        const { user } = renderApp("/plan?label=1");
        expect(await screen.findByText("Dad curry")).toBeVisible();
        expect(screen.queryByText("Kids pasta")).not.toBeInTheDocument();

        await user.click(await within(cell("lunch", 4)).findByRole("button", { name: /^Add lunch/ }));
        await user.click(await screen.findByRole("button", { name: /Weeknight chicken curry/ }));
        await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
        expect(backend.requestsTo("POST /api/meal-plan")[0].body).toMatchObject({ label_ids: [1] });
        release();
        await screen.findByRole("button", { name: "Labels: Dad", hidden: true });
      });

      it("labels a meal added while a label is selected, and not otherwise", async () => {
        const backend = mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [],
          "GET /api/recipes": page([recipeSummary({ id: 5, title: "Weeknight chicken curry" })]),
          "POST /api/meal-plan": plannedMeal({ recipe: curry }),
        });
        const { user } = renderApp("/plan?label=2");
        await screen.findByRole("button", { name: "Labels: Kids" });

        await user.click(await within(cell("lunch", 4)).findByRole("button", { name: /^Add lunch/ }));
        await user.click(await screen.findByRole("button", { name: /Weeknight chicken curry/ }));
        await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
        expect(backend.requestsTo("POST /api/meal-plan")[0].body).toMatchObject({ label_ids: [2] });
      });

      it("leaves the costs and the Grocery list link on the whole plan", async () => {
        mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [dadMeal, kidsMeal],
          "GET /api/meal-plan/cost": planCost({ total: 12.5, priced: 3, total_lines: 4 }),
        });
        const { user } = renderApp("/plan");
        await screen.findByText("Kids pasta");
        await user.click(within(await openLabels(user)).getByRole("radio", { name: "Dad" }));

        expect(await screen.findByText("$12.50")).toBeVisible();
        expect(screen.getByRole("link", { name: /Grocery list/, hidden: true })).toHaveAttribute(
          "href",
          "/groceries?start=2026-07-29&end=2026-08-02",
        );
      });
    });

    it("labels a one-off meal once its controls close", async () => {
      const backend = mockBackend({
        "GET /api/labels": [
          { ...dad, meals: 0 },
          { ...kids, meals: 0 },
        ],
        "GET /api/meal-plan": [
          plannedMeal({ entry_id: 3, plan_date: "2026-07-27", recipe: curry }),
        ],
        "PATCH /api/meal-plan/:id": (req: MockRequest) => ({
          ...plannedMeal({ entry_id: 3, plan_date: "2026-07-27", recipe: curry }),
          labels: [dad, kids],
          ...(req.body as object),
        }),
      });
      const { user } = renderApp("/plan");

      await user.click(await screen.findByRole("button", { name: "Actions for Weeknight chicken curry" }));
      await user.click(await screen.findByRole("button", { name: "Dad" }));
      await user.click(screen.getByRole("button", { name: "Kids" }));
      expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(0);
      await user.keyboard("{Escape}");

      await waitFor(() => expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(1));
      const patch = backend.requestsTo("PATCH /api/meal-plan/:id")[0];
      expect(patch.path).toBe("/api/meal-plan/3");
      expect(patch.body).toEqual({ label_ids: [1, 2] });
      expect(await within(cell("dinner", 0)).findByText("Kids")).toBeInTheDocument();
    });

    it("does not move a control from under the press that leaves an empty new label", async () => {
      // Put away as it lost the focus, the field shortened the controls before
      // the press on what is below it had landed.
      mockBackend({ "GET /api/labels": [], "GET /api/meal-plan": [plannedMeal({ plan_date: "2026-07-30", recipe: curry })] });
      const { user } = renderApp("/plan");
      await user.click(await screen.findByRole("button", { name: /^Actions for/ }));
      await user.click(await screen.findByRole("button", { name: "+ New" }));
      const repeat = screen.getByRole("button", { name: /^Repeat/ });
      await user.pointer({ keys: "[MouseLeft>]", target: repeat });
      expect(screen.getByRole("textbox", { name: "New label" })).toBeInTheDocument();
      await user.pointer({ keys: "[/MouseLeft]", target: repeat });
      expect(await screen.findByRole("button", { name: "Every day" })).toBeVisible();
    });

    it("makes a new label from a meal's controls and puts it on the meal", async () => {
      const backend = mockBackend({
        "GET /api/labels": [{ ...dad, meals: 0 }],
        "POST /api/labels": { id: 9, name: "Guests" },
        "GET /api/meal-plan": [
          plannedMeal({ entry_id: 3, plan_date: "2026-07-27", recipe: curry }),
        ],
        "PATCH /api/meal-plan/:id": () => ({
          ...plannedMeal({ entry_id: 3, plan_date: "2026-07-27", recipe: curry }),
          labels: [{ id: 9, name: "Guests" }],
        }),
      });
      const { user } = renderApp("/plan");

      await user.click(await screen.findByRole("button", { name: "Actions for Weeknight chicken curry" }));
      await user.click(await screen.findByRole("button", { name: "+ New" }));
      await user.type(await screen.findByRole("textbox", { name: "New label" }), "Guests{Enter}");

      expect(await screen.findByRole("button", { name: "Guests", pressed: true })).toBeVisible();
      expect(backend.requestsTo("POST /api/labels")[0].body).toEqual({ name: "Guests" });

      // The first puts the field away, the second the controls.
      await user.keyboard("{Escape}{Escape}");
      await waitFor(() => expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(1));
      expect(backend.requestsTo("PATCH /api/meal-plan/:id")[0].body).toEqual({ label_ids: [9] });
    });
  });
});
