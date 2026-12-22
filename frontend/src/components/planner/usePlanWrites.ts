import type { Dispatch, SetStateAction } from "react";

import { api, type PlannedMeal, type Scope } from "../../api";
import type { Action } from "../../useAction";
import { mealEdits, type EditOutcome, type MealChange } from "./mealEdits";
import { labelsForNew, type LabelFilter } from "./plan";
import { copies, type CellRef, type Placing } from "./placing";

/**
 * Every write the planner makes to the week, and what follows each one: the
 * week loaded again, or what was saved put on the loaded meal. Which
 * of the two, and how a meal already planned is written, is mealEdits' to say.
 */
export function usePlanWrites({
  action,
  filter,
  setEntries,
  reload,
  reloadLabels,
}: {
  /** Runs each write, and holds why the last one failed. */
  action: Action;
  /** The label filter, whose label a meal added under it gets. */
  filter: LabelFilter;
  setEntries: Dispatch<SetStateAction<PlannedMeal[] | null>>;
  /** Loads the week again. */
  reload: () => void;
  /** Loads the labels again, whose counts follow the meals that carry them. */
  reloadLabels: () => void;
}) {
  /**
   * Puts an edit's outcome on the page. What was saved goes on the loaded
   * meal, which also asks for the cost again: the meal's figure follows its
   * new count.
   */
  function settle(outcome: EditOutcome) {
    if (outcome.kind === "nothing") return;
    if (outcome.kind === "saved") {
      const { meal, servings, labels } = outcome;
      const written = {
        ...(servings && { servings: meal.servings }),
        ...(labels && { labels: meal.labels }),
      };
      setEntries((prev) => prev?.map((e) => (e.key === meal.key ? { ...e, ...written } : e)) ?? prev);
    } else {
      reload();
    }
    if (outcome.labels) reloadLabels();
  }

  /**
   * Runs an edit and puts its outcome on the page. Answers whether it wrote
   * anything: false for one that failed, or that changed nothing.
   */
  async function edit(write: () => Promise<EditOutcome>): Promise<boolean> {
    let outcome: EditOutcome = { kind: "nothing" };
    const ok = await action.run(async () => {
      outcome = await write();
    });
    if (ok) settle(outcome);
    return ok && outcome.kind !== "nothing";
  }

  /**
   * Plans a recipe on a cell, as a one-off with the recipe's own servings and
   * the selected label. Answers whether it went through.
   */
  async function plan({ date, meal }: CellRef, recipeId: number): Promise<boolean> {
    const labelIds = labelsForNew(filter);
    const ok = await action.run(() =>
      api.addMealPlanEntry({
        plan_date: date,
        meal,
        recipe_id: recipeId,
        ...(labelIds.length > 0 && { label_ids: labelIds }),
      }),
    );
    if (ok) reload();
    return ok;
  }

  /**
   * Puts a recipe or a meal on a cell, by a drag or a press. A recipe is
   * planned there; a meal moves there, or is copied. Answers whether
   * anything was written.
   */
  function dropOn(cell: CellRef, p: Placing, altKey: boolean): Promise<boolean> {
    if (p.kind === "recipe") return plan(cell, p.recipe.id);
    const { meal } = p;
    return edit(() =>
      copies(p, altKey) ? mealEdits.copy(meal, cell) : mealEdits.move(meal, cell),
    );
  }

  /**
   * Changes a meal's servings, labels or both in one write, which is how
   * a meal's controls send what they collected. A failed one loads the week
   * again, since what it put on screen may not be what the server kept.
   * Answers whether it went through.
   */
  async function change(meal: PlannedMeal, fields: MealChange, scope?: Scope) {
    const ok = await edit(() => mealEdits.change(meal, fields, scope));
    if (!ok) reload();
    return ok;
  }

  /** Makes a label, answering it; the labels are loaded again to list it. */
  async function createLabel(name: string) {
    const label = await api.createLabel(name);
    reloadLabels();
    return label;
  }

  return {
    settle,
    plan,
    dropOn,
    change,
    remove: (meal: PlannedMeal, scope?: Scope) => void edit(() => mealEdits.remove(meal, scope)),
    repeat: (meal: PlannedMeal, weekdays: number[] | null) =>
      void edit(() => mealEdits.setRepeat(meal, weekdays)),
    createLabel,
  };
}
