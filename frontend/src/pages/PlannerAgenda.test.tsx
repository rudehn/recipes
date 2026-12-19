/**
 * The planner below the width its week grid needs: a day at a time, and on a
 * phone, sheets for a meal's controls and for the week's picks.
 */

import { screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { PHONE, WEEK_GRID } from "../layout";
import { holdAnimations } from "../test/animations";
import { HttpError, mockBackend, type MockRequest } from "../test/backend";
import { plannedMeal, page, planCost, recipeSummary } from "../test/fixtures";
import { MEAL_ORDER, loadedRange, onWednesday } from "../test/planner";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

onWednesday();

describe("PlannerPage", () => {
  /**
   * The same week, narrow enough that seven columns of it no longer fit.
   *
   * The grid was 988px wide inside a 343px window: two days visible at a time,
   * with a sticky label column taking a third of what was left, and the week's
   * own controls scrolled off the side. A day at a time instead, which is the
   * direction a phone reads in.
   */
  describe("below the width the week grid needs", () => {
    /** The rows of one day card, in the order the day is eaten. */
    function agendaDay(dayIndex: number): HTMLElement {
      return document.querySelectorAll<HTMLElement>("li[data-day]")[dayIndex];
    }

    it("lays the week out as a day at a time", async () => {
      setViewportWidth(375);
      mockBackend({ "GET /api/meal-plan": [] });
      renderApp("/plan");
      await screen.findByText("Jul 27 - Aug 2");

      expect(document.querySelector('[data-layout="week"]')).toBeNull();
      expect(within(screen.getByRole("list", { name: "The week" })).getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent)).toEqual([
        "Mon · Nothing planned",
        "Tue · Nothing planned",
        "Today · Jul 29",
        "Thu · Jul 30",
        "Fri · Jul 31",
        "Sat · Aug 1",
        "Sun · Aug 2",
      ]);
    });

    it("folds the days before today to a line each, until one is pressed", async () => {
      setViewportWidth(375);
      mockBackend({
        "GET /api/meal-plan": [
          plannedMeal({ plan_date: "2026-07-27", recipe: recipeSummary({ title: "Banana bread" }) }),
        ],
      });
      const { user } = renderApp("/plan");

      const monday = await screen.findByRole("button", { name: "Mon · Banana bread" });
      expect(monday).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("link", { name: "Banana bread" })).not.toBeInTheDocument();
      await user.click(monday);

      expect(screen.getByRole("button", { name: "Mon · Jul 27" })).toHaveAttribute(
        "aria-expanded",
        "true",
      );
      expect(screen.getByRole("link", { name: "Banana bread" })).toBeVisible();
      // And no day of a week with no today in it.
      await user.click(screen.getByRole("button", { name: "Previous week" }));
      await screen.findByText("Jul 20 - 26");
      expect(screen.queryByRole("button", { name: /^Mon ·/ })).not.toBeInTheDocument();
    });

    it("gives every open day all four of its meals in All meals", async () => {
      setViewportWidth(375);
      mockBackend({ "GET /api/meal-plan": [] });
      renderApp("/plan");
      await screen.findAllByRole("button", { name: /^Add breakfast/ });

      expect(
        [...agendaDay(3).querySelectorAll("[data-cell]")].map((c) => c.getAttribute("data-cell")),
      ).toEqual(MEAL_ORDER.map((meal) => `2026-07-30|${meal}`));
    });

    it("marks today", async () => {
      setViewportWidth(375);
      mockBackend({ "GET /api/meal-plan": [] });
      renderApp("/plan");
      await screen.findByText("Jul 27 - Aug 2");

      const today = document.querySelectorAll("[aria-current='date']");
      expect(today).toHaveLength(1);
      expect(today[0]).toBe(agendaDay(2));
    });

    it("puts a planned meal in the right day's row", async () => {
      setViewportWidth(375);
      mockBackend({
        "GET /api/meal-plan": [
          plannedMeal({
            plan_date: "2026-07-30",
            meal: "dinner",
            recipe: recipeSummary({ title: "Weeknight chicken curry" }),
          }),
        ],
      });
      renderApp("/plan");

      await screen.findByText("Weeknight chicken curry");
      // Thursday, the fourth card.
      expect(agendaDay(3)).toHaveTextContent("Weeknight chicken curry");
      expect(agendaDay(2)).not.toHaveTextContent("Weeknight chicken curry");
    });

    it("plans a recipe into the meal whose add button was pressed", async () => {
      setViewportWidth(375);
      const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry" });
      const backend = mockBackend({
        "GET /api/meal-plan": [],
        "GET /api/recipes": page([curry]),
        "POST /api/meal-plan": plannedMeal({ recipe: curry }),
      });
      const { user } = renderApp("/plan");
      await screen.findByText("Jul 27 - Aug 2");

      await user.click(await screen.findByRole("button", { name: "Add lunch, Fri Jul 31" }));
      expect(await screen.findByRole("heading", { name: "Add to Friday lunch" })).toBeVisible();
      await user.click(await screen.findByRole("button", { name: /Weeknight chicken curry/ }));

      await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
      expect(backend.requestsTo("POST /api/meal-plan")[0].body).toEqual({
        plan_date: "2026-07-31",
        meal: "lunch",
        recipe_id: 5,
      });
    });

    it("still steps between weeks", async () => {
      setViewportWidth(375);
      const backend = mockBackend({ "GET /api/meal-plan": [] });
      const { user } = renderApp("/plan");
      await screen.findByText("Jul 27 - Aug 2");

      await user.click(screen.getByRole("button", { name: "Next week" }));

      await waitFor(() => expect(loadedRange(backend)).toEqual(["2026-08-03", "2026-08-09"]));
      expect(document.querySelectorAll("li[data-day]")).toHaveLength(7);
    });

    it("shows none of last week's meals under the next while it loads", async () => {
      setViewportWidth(375);
      const held: (() => void)[] = [];
      mockBackend({
        "GET /api/meal-plan": (req: MockRequest) =>
          req.searchParams.get("start") === "2026-07-27"
            ? [plannedMeal({ plan_date: "2026-07-30" })]
            : new Promise((resolve) => held.push(() => resolve([]))),
      });
      const { user } = renderApp("/plan");
      await screen.findByText("Weeknight chicken curry");

      await user.click(screen.getByRole("button", { name: "Next week" }));
      const week = screen.getByRole("list", { name: "The week" });
      expect(week).toHaveAttribute("aria-busy", "true");
      expect(screen.queryByText("Weeknight chicken curry")).not.toBeInTheDocument();
      // Nor is a night open until the meals are in to say so.
      expect(screen.queryByText("Open night")).not.toBeInTheDocument();

      await waitFor(() => expect(held).toHaveLength(1));
      held[0]();
      expect(await screen.findAllByText("Open night")).toHaveLength(7);
      expect(week).not.toBe(null);
    });

    it("does not move the page on its own", async () => {
      setViewportWidth(375);
      const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
      mockBackend({ "GET /api/meal-plan": [plannedMeal({ plan_date: "2026-07-30" })] });
      renderApp("/plan");
      await screen.findByText("Weeknight chicken curry");
      expect(scrolled).not.toHaveBeenCalled();
    });

    /* The grid is what a tablet in portrait gets, and the width it needs is
       the width WEEK_GRID names. */
    it("keeps the grid at exactly the width it fits in", async () => {
      setViewportWidth(WEEK_GRID + 1);
      mockBackend({ "GET /api/meal-plan": [] });
      renderApp("/plan");
      await screen.findByText("Jul 27 - Aug 2");

      expect(document.querySelector('[data-layout="week"]')).not.toBeNull();
      expect(document.querySelector('[data-layout="agenda"]')).toBeNull();
    });

    /*
     * On a phone a meal's "⋯" opens a sheet holding its servings, labels and
     * the rest, and its title goes to the recipe, as it does everywhere.
     */
    describe("on a phone", () => {
      const dad = { id: 1, name: "Dad" };
      const kids = { id: 2, name: "Kids" };
      const curry = recipeSummary({ id: 5, title: "Weeknight chicken curry", servings: 4 });
      const labelRows = [
        { ...dad, meals: 1 },
        { ...kids, meals: 0 },
      ];

      /** A day of repeat 1, every day, with no row of its own. */
      const repeatDay = (day: string) =>
        plannedMeal({
          entry_id: null,
          key: `r1-${day}`,
          plan_date: day,
          recipe: curry,
          repeat: { id: 1, weekdays: [0, 1, 2, 3, 4, 5, 6], starts_on: "2026-07-20", ends_on: null },
        });

      const sheet = (name: string) => screen.findByRole("dialog", { name });
      /** The "⋯" of the one meal on a day, Monday being 0. */
      const actionsOn = (dayIndex: number) =>
        waitFor(() => within(agendaDay(dayIndex)).getByRole("button", { name: /^Actions for/ }));
      const openPicks = () => screen.getByRole("button", { name: /^This week's picks/ });

      it("opens a meal's sheet with its servings, labels, repeat and remove", async () => {
        setViewportWidth(375);
        const meal = plannedMeal({
          entry_id: 3,
          plan_date: "2026-07-30",
          recipe: curry,
          labels: [dad],
        });
        const backend = mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [meal],
          "GET /api/meal-plan/cost": planCost({
            entries: [{ key: "e3", total: 6.2, priced: 9, total_lines: 9 }],
          }),
          "PATCH /api/meal-plan/:id": (req: MockRequest) => ({ ...meal, ...(req.body as object) }),
          "DELETE /api/meal-plan/:id": undefined,
        });
        const { user } = renderApp("/plan");

        const open = await actionsOn(3);
        expect(within(agendaDay(3)).getByText("Dad")).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Weeknight chicken curry" })).toHaveAttribute(
          "href",
          "/recipes/5",
        );

        await user.click(open);
        const dialog = await sheet("Thursday dinner");
        expect(within(dialog).getByRole("link", { name: "Weeknight chicken curry" })).toHaveAttribute(
          "href",
          "/recipes/5",
        );
        expect(
          await within(dialog).findByRole("img", { name: "$6.20, 9 of 9 ingredients priced" }),
        ).toBeInTheDocument();
        expect(within(dialog).getByRole("button", { name: /^Repeat/ })).toHaveTextContent(
          "Just this day",
        );
        expect(within(dialog).getByRole("button", { name: "Remove from Thursday" })).toBeVisible();

        // A one-off's servings save as they are tapped, as in a cell.
        await user.click(within(dialog).getByRole("button", { name: "More servings" }));
        expect(within(dialog).getByRole("textbox", { name: "Servings" })).toHaveValue("5");
        await waitFor(() => expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(1));
        expect(backend.requestsTo("PATCH /api/meal-plan/:id")[0].body).toEqual({ servings: 5 });

        // Its labels are one write, when the sheet closes.
        const forRow = within(dialog).getByRole("group", { name: "For" });
        expect(within(forRow).getByRole("button", { name: "Dad" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        await user.click(within(forRow).getByRole("button", { name: "Kids" }));
        await user.click(within(forRow).getByRole("button", { name: "Dad" }));
        await user.click(within(forRow).getByRole("button", { name: "Dad" }));
        expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(1);
        await user.click(within(dialog).getByRole("button", { name: "Close" }));

        await waitFor(() => expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(2));
        expect(backend.requestsTo("PATCH /api/meal-plan/:id")[1].body).toEqual({
          label_ids: [1, 2],
        });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        await user.click(await actionsOn(3));
        await user.click(
          within(await sheet("Thursday dinner")).getByRole("button", {
            name: "Remove from Thursday",
          }),
        );
        await waitFor(() => expect(backend.requestsTo("DELETE /api/meal-plan/:id")).toHaveLength(1));
        expect(backend.requestsTo("DELETE /api/meal-plan/:id")[0].path).toBe("/api/meal-plan/3");
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      it("closes cleanly when what opened it is gone", async () => {
        // Removing the meal takes its card, and the button that opened the
        // sheet, with it: focus has nowhere of its own to go back to.
        setViewportWidth(375);
        const errors = vi.spyOn(console, "error");
        onTestFinished(() => errors.mockRestore());
        const meal = plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry });
        let meals = [meal];
        mockBackend({
          "GET /api/meal-plan": () => meals,
          "DELETE /api/meal-plan/:id": () => {
            meals = [];
          },
        });
        const { user } = renderApp("/plan");

        await user.click(await actionsOn(3));
        await user.click(
          within(await sheet("Thursday dinner")).getByRole("button", { name: "Remove from Thursday" }),
        );

        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() =>
          expect(
            screen.queryByRole("link", { name: "Weeknight chicken curry" }),
          ).not.toBeInTheDocument(),
        );
        const active = document.activeElement;
        expect(
          active === document.body || document.querySelector(".planner-page")!.contains(active),
        ).toBe(true);
        expect(errors).not.toHaveBeenCalled();
      });

      it("takes no second tap while the sheet slides out", async () => {
        // A tap on Remove closes the sheet; until it has slid away, a second
        // tap must not land on Remove again.
        setViewportWidth(375);
        holdAnimations();
        const meal = plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry });
        mockBackend({ "GET /api/meal-plan": [meal], "DELETE /api/meal-plan/:id": undefined });
        const { user } = renderApp("/plan");

        await user.click(await actionsOn(3));
        const dialog = await sheet("Thursday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Remove from Thursday" }));

        // Still on screen, sliding out, and out of reach.
        expect(dialog).toBeInTheDocument();
        expect(dialog).toHaveAttribute("inert");
      });

      it("makes a label from the sheet and puts it on the meal", async () => {
        setViewportWidth(375);
        const meal = plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry });
        const backend = mockBackend({
          "GET /api/labels": labelRows,
          "POST /api/labels": { id: 9, name: "Guests" },
          "GET /api/meal-plan": [meal],
          "PATCH /api/meal-plan/:id": (req: MockRequest) => ({ ...meal, ...(req.body as object) }),
        });
        const { user } = renderApp("/plan");

        await user.click(await actionsOn(3));
        const dialog = await sheet("Thursday dinner");
        await user.click(within(dialog).getByRole("button", { name: "+ New" }));
        // Escape here only puts the field away, and leaves the sheet open.
        await user.keyboard("{Escape}");
        expect(dialog).toBeInTheDocument();
        await user.click(within(dialog).getByRole("button", { name: "+ New" }));
        await user.type(within(dialog).getByRole("textbox", { name: "New label" }), "Guests{Enter}");

        expect(
          await within(dialog).findByRole("button", { name: "Guests", pressed: true }),
        ).toBeInTheDocument();
        expect(backend.requestsTo("POST /api/labels")[0].body).toEqual({ name: "Guests" });
        await user.click(within(dialog).getByRole("button", { name: "Close" }));
        await waitFor(() => expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(1));
        expect(backend.requestsTo("PATCH /api/meal-plan/:id")[0].body).toEqual({ label_ids: [9] });
      });

      it("labels a repeated meal from the sheet with one question when it closes", async () => {
        setViewportWidth(375);
        const backend = mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [repeatDay("2026-07-30")],
          "PATCH /api/meal-plan/repeats/:id/days/:day": undefined,
          "PATCH /api/meal-plan/:id": undefined,
        });
        const { user } = renderApp("/plan");

        const open = await actionsOn(3);
        expect(within(agendaDay(3)).getByRole("img", { name: "Repeats" })).toBeVisible();
        await user.click(open);
        const dialog = await sheet("Thursday dinner");
        expect(within(dialog).getByRole("button", { name: /^Repeat/ })).toHaveTextContent(
          "Every day",
        );
        await user.click(within(dialog).getByRole("button", { name: "More servings" }));
        await user.click(within(dialog).getByRole("button", { name: "More servings" }));
        await user.click(within(dialog).getByRole("button", { name: "Dad" }));
        await user.click(within(dialog).getByRole("button", { name: "Kids" }));
        expect(within(dialog).getByRole("textbox", { name: "Servings" })).toHaveValue("6");
        // Changing the days waits for these to be saved, since it is a change
        // of its own from this day on.
        expect(within(dialog).getByRole("button", { name: /^Repeat/ })).toHaveAttribute(
          "aria-disabled",
          "true",
        );
        expect(within(dialog).getByRole("button", { name: /^Repeat/ })).toHaveAccessibleDescription(
          "Close to save the changes above, then change its days, move or copy it.",
        );
        expect(backend.requestsTo("PATCH /api/meal-plan/repeats/:id/days/:day")).toHaveLength(0);

        await user.click(within(dialog).getByRole("button", { name: "Close" }));
        expect(
          within(dialog).getByRole("group", { name: "Which days get these changes?" }),
        ).toBeInTheDocument();
        expect(backend.requestsTo("PATCH /api/meal-plan/repeats/:id/days/:day")).toHaveLength(0);
        await user.click(within(dialog).getByRole("button", { name: "From Thu, Jul 30 on" }));

        await waitFor(() =>
          expect(backend.requestsTo("PATCH /api/meal-plan/repeats/:id/days/:day")).toHaveLength(1),
        );
        const [request] = backend.requestsTo("PATCH /api/meal-plan/repeats/:id/days/:day");
        expect(request.path).toBe("/api/meal-plan/repeats/1/days/2026-07-30");
        expect(request.body).toMatchObject({ scope: "from", servings: 6, label_ids: [1, 2] });
        expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(0);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      it("closes a repeated meal's sheet without a question when nothing changed", async () => {
        setViewportWidth(375);
        const backend = mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [repeatDay("2026-07-30")],
          "PATCH /api/meal-plan/repeats/:id/days/:day": undefined,
        });
        const { user } = renderApp("/plan");

        await user.click(await actionsOn(3));
        const dialog = await sheet("Thursday dinner");
        // A count stepped and back, and a label ticked and unticked, is no change.
        await user.click(within(dialog).getByRole("button", { name: "More servings" }));
        await user.click(within(dialog).getByRole("button", { name: "Fewer servings" }));
        await user.click(within(dialog).getByRole("button", { name: "Kids" }));
        await user.click(within(dialog).getByRole("button", { name: "Kids" }));
        await user.keyboard("{Escape}");

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(backend.requestsTo("PATCH /api/meal-plan/repeats/:id/days/:day")).toHaveLength(0);
      });

      it("asks which days a repeated meal is removed from, and Cancel keeps it", async () => {
        setViewportWidth(375);
        const backend = mockBackend({
          "GET /api/meal-plan": [repeatDay("2026-07-30")],
          "DELETE /api/meal-plan/repeats/:id/days/:day": undefined,
          "DELETE /api/meal-plan/:id": undefined,
        });
        const { user } = renderApp("/plan");

        await user.click(await actionsOn(3));
        const dialog = await sheet("Thursday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Remove from Thursday" }));
        await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
        // Back on the sheet, with nothing removed.
        expect(within(dialog).getByRole("button", { name: "Remove from Thursday" })).toBeVisible();

        await user.click(within(dialog).getByRole("button", { name: "Remove from Thursday" }));
        await user.click(within(dialog).getByRole("button", { name: "Just this day" }));

        await waitFor(() =>
          expect(backend.requestsTo("DELETE /api/meal-plan/repeats/:id/days/:day")).toHaveLength(
            1,
          ),
        );
        const [request] = backend.requestsTo("DELETE /api/meal-plan/repeats/:id/days/:day");
        expect(request.path).toBe("/api/meal-plan/repeats/1/days/2026-07-30");
        expect(request.searchParams.get("scope")).toBe("day");
        expect(backend.requestsTo("DELETE /api/meal-plan/:id")).toHaveLength(0);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      it("repeats a meal from its sheet, and not on a day that has passed", async () => {
        setViewportWidth(375);
        const backend = mockBackend({
          "GET /api/meal-plan": [
            plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry }),
            plannedMeal({
              entry_id: 4,
              plan_date: "2026-07-27",
              recipe: recipeSummary({ id: 6, title: "Banana bread" }),
            }),
          ],
          "POST /api/meal-plan/:id/repeat": {
            id: 1,
            weekdays: [3],
            starts_on: "2026-07-30",
            ends_on: null,
          },
        });
        const { user } = renderApp("/plan");

        await user.click(await screen.findByRole("button", { name: "Mon · Banana bread" }));
        await user.click(await actionsOn(0));
        let dialog = await sheet("Monday dinner");
        const past = within(dialog).getByRole("button", { name: /^Repeat/ });
        expect(past).toHaveAttribute("aria-disabled", "true");
        expect(past).toHaveAccessibleDescription("That day has passed");
        await user.click(past);
        expect(within(dialog).queryByRole("button", { name: /^Every/ })).not.toBeInTheDocument();
        await user.click(within(dialog).getByRole("button", { name: "Close" }));

        await user.click(await actionsOn(3));
        dialog = await sheet("Thursday dinner");
        await user.click(within(dialog).getByRole("button", { name: /^Repeat/ }));
        await user.click(within(dialog).getByRole("button", { name: "Every Thursday" }));

        await waitFor(() =>
          expect(backend.requestsTo("POST /api/meal-plan/:id/repeat")).toHaveLength(1),
        );
        expect(backend.requestsTo("POST /api/meal-plan/:id/repeat")[0].path).toBe(
          "/api/meal-plan/3/repeat",
        );
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      it("moves and copies a meal to a day and meal chosen in its sheet", async () => {
        setViewportWidth(375);
        const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
        const oneOff = plannedMeal({
          entry_id: 3,
          plan_date: "2026-07-30",
          recipe: curry,
          labels: [dad],
        });
        let moved = false;
        const backend = mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": () => [
            moved ? { ...oneOff, plan_date: "2026-08-01", meal: "lunch" } : oneOff,
            { ...repeatDay("2026-08-02"), servings: 2 },
          ],
          "PATCH /api/meal-plan/:id": () => {
            moved = true;
            return plannedMeal({ entry_id: 3 });
          },
          "POST /api/meal-plan": plannedMeal({ recipe: curry }),
          "POST /api/meal-plan/repeats/:id/days/:day/move": plannedMeal({ recipe: curry }),
        });
        const { user } = renderApp("/plan");

        // A one-off moves to the day and meal chosen; its own cell is no
        // place to move it to.
        await user.click(await actionsOn(3));
        let dialog = await sheet("Thursday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Move to…" }));
        const day = () => within(dialog).getByRole("group", { name: "Day" });
        const meal = () => within(dialog).getByRole("group", { name: "Meal" });
        expect(within(day()).getByRole("button", { name: "Thursday, Jul 30" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        expect(within(meal()).getByRole("button", { name: "Dinner" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        expect(within(dialog).getByRole("button", { name: "Move" })).toBeDisabled();
        await user.click(within(day()).getByRole("button", { name: "Saturday, Aug 1" }));
        await user.click(within(meal()).getByRole("button", { name: "Lunch" }));
        // What each day scrolled to held as it was scrolled to.
        const scrolledTo: string[] = [];
        scrolled.mockImplementation(function (this: Element) {
          scrolledTo.push(this.textContent ?? "");
        });
        await user.click(within(dialog).getByRole("button", { name: "Move" }));

        await waitFor(() => expect(backend.requestsTo("PATCH /api/meal-plan/:id")).toHaveLength(1));
        expect(backend.requestsTo("PATCH /api/meal-plan/:id")[0].body).toEqual({
          plan_date: "2026-08-01",
          meal: "lunch",
        });
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        // Its new day is brought into view, as a placed pick's is, once the
        // week has loaded with it there: a day above it may be shorter now.
        await waitFor(() => expect(scrolledTo.at(-1)).toMatch(/^Sat · Aug 1/));
        expect(scrolledTo.at(-1)).toContain("Weeknight chicken curry");

        // A repeated day copies as a one-off with its own servings and labels;
        // Back leaves the sheet as it was.
        await user.click(await actionsOn(6));
        dialog = await sheet("Sunday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Copy to…" }));
        await user.click(within(dialog).getByRole("button", { name: "Back" }));
        expect(within(dialog).getByRole("button", { name: "Copy to…" })).toHaveFocus();
        await user.click(within(dialog).getByRole("button", { name: "Copy to…" }));
        await user.click(within(meal()).getByRole("button", { name: "Breakfast" }));
        await user.click(within(dialog).getByRole("button", { name: "Copy" }));
        await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
        expect(backend.requestsTo("POST /api/meal-plan")[0].body).toEqual({
          plan_date: "2026-08-02",
          meal: "breakfast",
          recipe_id: 5,
          servings: 2,
        });

        // And moves through its repeat, that day alone.
        await user.click(await actionsOn(6));
        dialog = await sheet("Sunday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Move to…" }));
        await user.click(within(day()).getByRole("button", { name: "Friday, Jul 31" }));
        await user.click(within(dialog).getByRole("button", { name: "Move" }));
        const moves = () => backend.requestsTo("POST /api/meal-plan/repeats/:id/days/:day/move");
        await waitFor(() => expect(moves()).toHaveLength(1));
        expect(moves()[0].params).toEqual({ id: "1", day: "2026-08-02" });
        expect(moves()[0].body).toEqual({ plan_date: "2026-07-31", meal: "dinner" });
      });

      it("saves a one-off's waiting labels before moving it", async () => {
        setViewportWidth(375);
        const backend = mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [
            plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry }),
            repeatDay("2026-08-02"),
          ],
          "PATCH /api/meal-plan/:id": plannedMeal({ entry_id: 3 }),
          "POST /api/meal-plan": plannedMeal({ recipe: curry }),
        });
        const { user } = renderApp("/plan");

        await user.click(await actionsOn(3));
        const dialog = await sheet("Thursday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Kids" }));
        await user.click(within(dialog).getByRole("button", { name: "Copy to…" }));
        await user.click(within(dialog).getByRole("button", { name: "Lunch" }));
        await user.click(within(dialog).getByRole("button", { name: "Copy" }));
        await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
        expect(backend.requestsTo("PATCH /api/meal-plan/:id")[0].body).toEqual({ label_ids: [2] });
        // The copy is of the meal as it now is.
        expect(backend.requestsTo("POST /api/meal-plan")[0].body).toEqual({
          plan_date: "2026-07-30",
          meal: "lunch",
          recipe_id: 5,
          label_ids: [2],
        });
      });

      it("ends Move to… and Copy to… on a button as wide as the sheet, like Place", async () => {
        setViewportWidth(375);
        mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [repeatDay("2026-08-02")],
        });
        const { user } = renderApp("/plan");

        for (const [verb, action] of [
          ["Move to…", "Move"],
          ["Copy to…", "Copy"],
        ]) {
          await user.click(await actionsOn(6));
          const dialog = await sheet("Sunday dinner");
          await user.click(within(dialog).getByRole("button", { name: verb }));
          const button = within(dialog).getByRole("button", { name: action });
          // A column of full-width controls.
          expect(button.parentElement).toHaveClass("flex", "flex-col");
          await user.click(within(dialog).getByRole("button", { name: "Close" }));
          await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        }
      });

      it("keeps Move and Copy focusable but inert while changes wait", async () => {
        setViewportWidth(375);
        mockBackend({
          "GET /api/labels": labelRows,
          "GET /api/meal-plan": [repeatDay("2026-08-02")],
        });
        const { user } = renderApp("/plan");

        await user.click(await actionsOn(6));
        const dialog = await sheet("Sunday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Kids" }));
        for (const name of ["Move to…", "Copy to…"]) {
          const button = within(dialog).getByRole("button", { name });
          expect(button).toHaveAttribute("aria-disabled", "true");
          expect(button).toHaveAccessibleDescription(
            "Close to save the changes above, then change its days, move or copy it.",
          );
          // Still reachable, so it can still say why it waits.
          button.focus();
          expect(button).toHaveFocus();
          await user.click(button);
        }
        expect(within(dialog).queryByRole("group", { name: "Day" })).not.toBeInTheDocument();
      });

      it("opens the picks sheet on its search, without dropping its suggestions over the picks", async () => {
        setViewportWidth(375);
        mockBackend({
          "GET /api/meal-plan": [],
          "GET /api/meal-plan/picks": [{ id: 105, week_start: "2026-07-27", recipe: curry }],
          "GET /api/recipes/searches": [],
        });
        const { user } = renderApp("/plan");
        await screen.findByText("Jul 27 - Aug 2");

        await user.click(openPicks());
        const picks = await sheet("Picks");

        const search = within(picks).getByRole("combobox", { name: "Search recipes" });
        await waitFor(() => expect(search).toHaveFocus());
        // Long enough for the recent searches to have been asked for and shown.
        await new Promise((done) => setTimeout(done, 50));
        expect(search).toHaveAttribute("aria-expanded", "false");
        expect(within(picks).queryByText(/Searches you open a recipe from/)).not.toBeInTheDocument();
      });

      it("hands focus back to Picks once a pick's place sheet closes", async () => {
        // The pick's row went with the Picks sheet, so the place sheet hands
        // focus to the button that opened Picks rather than to nowhere.
        setViewportWidth(375);
        mockBackend({
          "GET /api/meal-plan": [],
          "GET /api/meal-plan/picks": [{ id: 105, week_start: "2026-07-27", recipe: curry }],
        });
        const { user } = renderApp("/plan");
        await screen.findByText("Jul 27 - Aug 2");

        await user.click(openPicks());
        await user.click(
          await within(await sheet("Picks")).findByRole("button", { name: /^Weeknight chicken curry/ }),
        );
        const place = await sheet("Place Weeknight chicken curry");
        await user.click(within(place).getByRole("button", { name: "Close" }));

        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() => expect(openPicks()).toHaveFocus());
      });

      it("places a pick on a day and meal from the picks sheet", async () => {
        setViewportWidth(375);
        const backend = mockBackend({
          "GET /api/labels": [{ ...kids, meals: 0 }],
          "GET /api/meal-plan": [],
          "GET /api/meal-plan/picks": [{ id: 105, week_start: "2026-07-27", recipe: curry }],
          "POST /api/meal-plan": plannedMeal({ recipe: curry }),
        });
        const { user } = renderApp("/plan?label=2");
        await screen.findByText("Jul 27 - Aug 2");

        const open = openPicks();
        expect(open).toHaveAttribute("aria-haspopup", "dialog");
        await user.click(open);
        const picks = await sheet("Picks");
        await user.click(
          await within(picks).findByRole("button", { name: /^Weeknight chicken curry/ }),
        );

        const place = await sheet("Place Weeknight chicken curry");
        const day = within(place).getByRole("group", { name: "Day" });
        expect(within(day).getAllByRole("button").map((b) => b.textContent?.[0])).toEqual([
          "M",
          "T",
          "W",
          "T",
          "F",
          "S",
          "S",
        ]);
        // Today, in this week, and dinner.
        expect(within(day).getByRole("button", { name: "Wednesday, Jul 29" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );
        const meal = within(place).getByRole("group", { name: "Meal" });
        expect(within(meal).getByRole("button", { name: "Dinner" })).toHaveAttribute(
          "aria-pressed",
          "true",
        );

        await user.click(within(day).getByRole("button", { name: "Friday, Jul 31" }));
        await user.click(within(meal).getByRole("button", { name: "Lunch" }));
        expect(within(day).getByRole("button", { name: "Wednesday, Jul 29" })).toHaveAttribute(
          "aria-pressed",
          "false",
        );
        await user.click(within(place).getByRole("button", { name: "Place" }));

        await waitFor(() => expect(backend.requestsTo("POST /api/meal-plan")).toHaveLength(1));
        expect(backend.requestsTo("POST /api/meal-plan")[0].body).toEqual({
          plan_date: "2026-07-31",
          meal: "lunch",
          recipe_id: 5,
          label_ids: [2],
        });
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() => expect(backend.requestsTo("GET /api/meal-plan")).toHaveLength(2));
      });

      /* The picks' row is under the list, and the day a pick goes to is often
         days above it: placed out of sight, it would look as if
         nothing had happened. */
      it("brings the day a pick was placed on into view", async () => {
        setViewportWidth(375);
        const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
        mockBackend({
          "GET /api/meal-plan": [],
          "GET /api/meal-plan/picks": [{ id: 105, week_start: "2026-07-27", recipe: curry }],
          "POST /api/meal-plan": plannedMeal({ recipe: curry }),
        });
        const { user } = renderApp("/plan");
        await screen.findByText("Jul 27 - Aug 2");

        await user.click(openPicks());
        await user.click(
          await within(await sheet("Picks")).findByRole("button", {
            name: /^Weeknight chicken curry/,
          }),
        );
        const place = await sheet("Place Weeknight chicken curry");
        await user.click(within(place).getByRole("button", { name: "Sunday, Aug 2" }));
        scrolled.mockClear();
        await user.click(within(place).getByRole("button", { name: "Place" }));

        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
        await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1));
        expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
        expect(scrolled.mock.contexts[0]).toHaveTextContent(/^Sun · Aug 2/);
      });

      it("leaves the list where it is when a pick could not be placed", async () => {
        setViewportWidth(375);
        const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
        mockBackend({
          "GET /api/meal-plan": [],
          "GET /api/meal-plan/picks": [{ id: 105, week_start: "2026-07-27", recipe: curry }],
          "POST /api/meal-plan": () => new HttpError(500),
        });
        const { user } = renderApp("/plan");
        await screen.findByText("Jul 27 - Aug 2");

        await user.click(openPicks());
        await user.click(
          await within(await sheet("Picks")).findByRole("button", {
            name: /^Weeknight chicken curry/,
          }),
        );
        const place = await sheet("Place Weeknight chicken curry");
        scrolled.mockClear();
        await user.click(within(place).getByRole("button", { name: "Place" }));

        expect(await within(place).findByRole("alert")).toBeVisible();
        expect(scrolled).not.toHaveBeenCalled();
      });

      it("chooses no day for a pick in a week without today", async () => {
        setViewportWidth(375);
        mockBackend({
          "GET /api/meal-plan": [],
          "GET /api/meal-plan/picks": [{ id: 105, week_start: "2026-08-03", recipe: curry }],
        });
        const { user } = renderApp("/plan");
        await user.click(await screen.findByRole("button", { name: "Next week" }));
        await screen.findByText("Aug 3 - 9");

        await user.click(openPicks());
        await user.click(
          await within(await sheet("Picks")).findByRole("button", {
            name: /^Weeknight chicken curry/,
          }),
        );
        const place = await sheet("Place Weeknight chicken curry");
        expect(within(place).queryByRole("button", { pressed: true, name: /day,/ })).toBeNull();
        expect(within(place).getByRole("button", { name: "Place" })).toBeDisabled();
        await user.click(within(place).getByRole("button", { name: "Tuesday, Aug 4" }));
        expect(within(place).getByRole("button", { name: "Place" })).toBeEnabled();
      });

      describe("an open night", () => {
        const bread = recipeSummary({ id: 6, title: "Banana bread" });
        const salmon = recipeSummary({ id: 7, title: "Miso salmon" });
        const suggested = (recipe: typeof curry) => ({
          id: recipe.id + 100,
          week_start: "2026-07-27",
          recipe,
          suggested: true,
        });
        /** A dinner today and on each later day but Saturday and Sunday. */
        const dinners = ["29", "30", "31"].map((day, i) =>
          plannedMeal({ entry_id: i + 1, plan_date: `2026-07-${day}`, recipe: curry }),
        );
        const notes = (open_nights: number) => ({ offered: true, open_nights, notes: {} });

        it("shows each open night a suggestion of its own, and adds it there", async () => {
          setViewportWidth(375);
          const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
          let meals = dinners;
          const added = plannedMeal({ entry_id: 9, plan_date: "2026-08-02", recipe: salmon });
          const backend = mockBackend({
            "GET /api/meal-plan": () => meals,
            "GET /api/meal-plan/picks": [suggested(bread), suggested(salmon)],
            "GET /api/meal-plan/suggestions": notes(2),
            "POST /api/meal-plan": () => {
              meals = [...dinners, added];
              return added;
            },
          });
          const { user } = renderApp("/plan");

          await screen.findByRole("button", { name: "Add to Sunday" });
          expect(agendaDay(5)).toHaveTextContent("Banana bread");
          expect(agendaDay(6)).toHaveTextContent("Miso salmon");
          // Two presses before the week is back are one meal.
          await user.dblClick(screen.getByRole("button", { name: "Add to Sunday" }));

          await waitFor(() =>
            expect(screen.queryByRole("button", { name: "Add to Sunday" })).not.toBeInTheDocument(),
          );
          expect(backend.requestsTo("POST /api/meal-plan").map((r) => r.body)).toEqual([
            { plan_date: "2026-08-02", meal: "dinner", recipe_id: 7 },
          ]);
          // Saturday still offers what it did.
          expect(agendaDay(5)).toHaveTextContent("Banana bread");
          await waitFor(() => expect(scrolled.mock.contexts.at(-1)).toBe(agendaDay(6)));
          // The button went with the open night, so the focus stays in its place.
          expect(document.querySelector('[data-cell="2026-08-02|dinner"]')).toHaveFocus();
        });

        it("swaps one night's suggestion and leaves the others' be", async () => {
          setViewportWidth(375);
          const tacos = recipeSummary({ id: 8, title: "Fish tacos" });
          const backend = mockBackend({
            "GET /api/meal-plan": dinners,
            "GET /api/meal-plan/picks": [suggested(bread), suggested(salmon)],
            "GET /api/meal-plan/suggestions": notes(2),
            "POST /api/meal-plan/picks/:id/turn-down": [suggested(salmon), suggested(tacos)],
          });
          const { user } = renderApp("/plan");
          await screen.findByText("Banana bread");

          await user.click(within(agendaDay(5)).getByRole("button", { name: "Another" }));

          expect(await within(agendaDay(5)).findByText("Fish tacos")).toBeVisible();
          expect(agendaDay(6)).toHaveTextContent("Miso salmon");
          expect(
            backend.requestsTo("POST /api/meal-plan/picks/:id/turn-down")[0].params.id,
          ).toBe("106");
        });

        it("lets the night be picked for by hand", async () => {
          setViewportWidth(375);
          mockBackend({
            "GET /api/meal-plan": dinners,
            "GET /api/meal-plan/picks": [suggested(bread)],
            "GET /api/meal-plan/suggestions": notes(2),
          });
          const { user } = renderApp("/plan");
          await user.click(await screen.findByRole("button", { name: "Pick myself" }));
          expect(
            await screen.findByRole("dialog", { name: "Add to Saturday dinner" }),
          ).toBeVisible();
        });

        it("offers to suggest dinners once, on the first open night", async () => {
          setViewportWidth(375);
          const backend = mockBackend({
            "GET /api/meal-plan": dinners,
            "GET /api/meal-plan/picks": [],
            "GET /api/meal-plan/suggestions": notes(2),
            "POST /api/meal-plan/suggestions": [suggested(bread), suggested(salmon)],
          });
          const { user } = renderApp("/plan");
          const suggest = await screen.findByRole("button", { name: "Suggest dinners" });
          expect(agendaDay(5)).toContainElement(suggest);
          expect(screen.getAllByText("Open night")).toHaveLength(2);

          await user.click(suggest);
          expect(await screen.findByRole("button", { name: "Add to Saturday" })).toBeVisible();
          expect(screen.getByRole("button", { name: "Add to Sunday" })).toBeVisible();
          expect(backend.requestsTo("POST /api/meal-plan/suggestions")[0].body).toEqual({
            week_start: "2026-07-27",
            today: "2026-07-29",
          });
        });

        it("says why a suggestion could not be added", async () => {
          setViewportWidth(375);
          mockBackend({
            "GET /api/meal-plan": dinners,
            "GET /api/meal-plan/picks": [suggested(bread)],
            "GET /api/meal-plan/suggestions": notes(2),
            "POST /api/meal-plan": new HttpError(503, "Server is restarting"),
          });
          const { user } = renderApp("/plan");
          await user.click(await screen.findByRole("button", { name: "Add to Saturday" }));
          expect(await screen.findByText("Server is restarting")).toBeVisible();
          // Still there to try again.
          expect(screen.getByRole("button", { name: "Add to Saturday" })).toHaveAttribute(
            "aria-disabled",
            "false",
          );
        });
      });

      it("shows every meal once one goes where Dinner would hide it, for this visit", async () => {
        setViewportWidth(375);
        localStorage.setItem("plan-view", "dinner");
        const meal = plannedMeal({ entry_id: 3, plan_date: "2026-07-30", recipe: curry });
        let moved = false;
        mockBackend({
          "GET /api/meal-plan": () => [moved ? { ...meal, meal: "lunch" } : meal],
          "PATCH /api/meal-plan/:id": () => {
            moved = true;
            return { ...meal, meal: "lunch" };
          },
        });
        const { user } = renderApp("/plan");
        await user.click(await actionsOn(3));
        const dialog = await sheet("Thursday dinner");
        await user.click(within(dialog).getByRole("button", { name: "Move to…" }));
        await user.click(within(dialog).getByRole("button", { name: "Lunch" }));
        await user.click(within(dialog).getByRole("button", { name: "Move" }));

        await waitFor(() =>
          expect(
            document.querySelector('[data-cell="2026-07-30|lunch"]'),
          ).toHaveTextContent("Weeknight chicken curry"),
        );
        expect(localStorage.getItem("plan-view")).toBe("dinner");
      });
    });

    /* A tablet's agenda has the room the phone does not: the picks stay
       beside the week, and a meal's controls open beside the meal. */
    it("keeps the picks and a meal's controls beside the week above a phone's width", async () => {
      setViewportWidth(PHONE + 1);
      mockBackend({
        "GET /api/meal-plan": [plannedMeal({ entry_id: 3, plan_date: "2026-07-30" })],
      });
      const { user } = renderApp("/plan");

      expect(await screen.findByRole("link", { name: "Weeknight chicken curry" })).toBeVisible();
      expect(document.querySelector('[data-layout="agenda"]')).not.toBeNull();
      expect(screen.getByRole("complementary", { name: "Picks" })).toBeVisible();
      await user.click(screen.getByRole("button", { name: "Actions for Weeknight chicken curry" }));
      const controls = await screen.findByRole("dialog", { name: "Thursday dinner" });
      // Moving starts on the week itself, whose days are in sight.
      await user.click(within(controls).getByRole("button", { name: "Move to…" }));
      await user.click(
        await screen.findByRole("button", { name: "Move Weeknight chicken curry on Fri dinner" }),
      );
    });
  });
});
