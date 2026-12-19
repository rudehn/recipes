import { api, type PlannedMeal, type Repeat, type Scope } from "../../api";
import { toISODate } from "../../dates";
import { isPast, sameWeekdays } from "./plan";
import type { CellRef } from "./placing";

/**
 * Every edit to a meal already on the plan, in front of the api.
 *
 * A planned meal is a one-off, a row of its own, or a day of a repeat, which
 * the server works out on read. The two are written through different
 * endpoints, and a repeated meal's change also needs the owner's answer to
 * Just this day or From this day on. That is all decided here, so a caller
 * hands over the meal as it is shown and gets back what the page should do
 * next.
 *
 * A repeated meal is changed through its repeat, never as a row of its own:
 * even a day that already has a row (changed on its own before) is still the
 * repeat's, and its Just this day goes through the repeat too.
 */

/**
 * A change to a meal made in one write: its servings (null for the recipe's
 * own count) and its labels, whichever of the two is given.
 */
export interface MealChange {
  servings?: number | null;
  labelIds?: number[];
}

/**
 * What the page does once an edit has gone through: put the meal the server
 * answered in place of the loaded one, load the week again, or nothing, for
 * an edit that changed nothing and was never sent. `labels` says the label
 * counts follow the meals that carry them, and need loading again too. A saved
 * meal also says whether its servings were written: only what was is taken from
 * it, as another write to the same meal may have been answered since.
 */
export type EditOutcome =
  | { kind: "saved"; meal: PlannedMeal; servings: boolean; labels: boolean }
  | { kind: "reload"; labels: boolean }
  | { kind: "nothing" };

const NOTHING: EditOutcome = { kind: "nothing" };
const RELOAD: EditOutcome = { kind: "reload", labels: false };

/** A meal planned once, which is always a row of its own. */
type OneOffMeal = PlannedMeal & { repeat: null; entry_id: number };
/** A day of a repeat; a day changed on its own also has a row. */
type RepeatedMeal = PlannedMeal & { repeat: Repeat };

/** A meal as what it is. A one-off without a row is a mistake, and throws. */
function classify(meal: PlannedMeal): OneOffMeal | RepeatedMeal {
  if (meal.repeat !== null) return { ...meal, repeat: meal.repeat };
  if (meal.entry_id === null) {
    throw new Error(`A one-off meal is always a row (${meal.key}).`);
  }
  return { ...meal, repeat: null, entry_id: meal.entry_id };
}

/**
 * A repeated meal's scope. One left out is a mistake, and throws: no edit
 * chooses Just this day or From this day on for the owner.
 */
function scopeOf(meal: PlannedMeal, scope: Scope | undefined): Scope {
  if (scope === undefined) {
    throw new Error(`A change to a repeated meal needs a scope (${meal.key}).`);
  }
  return scope;
}

/** The owner's today, which a repeat's days are judged against rather than the server's. */
const today = () => toISODate(new Date());

const isOwnCell = (meal: PlannedMeal, { date, meal: slot }: CellRef) =>
  meal.plan_date === date && meal.meal === slot;

/** Whether an edit to `meal` asks Just this day or From this day on first: a repeated one's does. */
export const asksScope = (meal: PlannedMeal) => meal.repeat !== null;

/**
 * Whether `meal` can be changed from its day on. A repeat never changes the
 * past, so a day that has passed only offers itself.
 */
export const allowsFrom = (meal: PlannedMeal) => !isPast(meal.plan_date);

export const mealEdits = {
  /**
   * Changes a meal's servings, labels or both in one write. A one-off answers
   * itself as saved; a repeated meal's change can reach days other than the
   * one shown, so the week is loaded again.
   */
  async change(
    meal: PlannedMeal,
    { servings, labelIds }: MealChange,
    scope?: Scope,
  ): Promise<EditOutcome> {
    const fields = {
      ...(servings !== undefined && { servings }),
      ...(labelIds !== undefined && { label_ids: labelIds }),
    };
    const labels = labelIds !== undefined;
    const known = classify(meal);
    if (known.repeat === null) {
      const saved = await api.updateMealPlanEntry(known.entry_id, fields);
      return { kind: "saved", meal: saved, servings: servings !== undefined, labels };
    }
    await api.changeRepeatDay(
      known.repeat.id,
      known.plan_date,
      { scope: scopeOf(meal, scope), ...fields },
      today(),
    );
    return { kind: "reload", labels };
  },

  /**
   * Moves a meal to another cell. A repeated meal's day moves alone, to
   * somewhere the repeat never goes, so there is nothing to ask. Put back
   * where it is, it stays.
   */
  async move(meal: PlannedMeal, cell: CellRef): Promise<EditOutcome> {
    if (isOwnCell(meal, cell)) return NOTHING;
    const known = classify(meal);
    if (known.repeat === null) {
      await api.updateMealPlanEntry(known.entry_id, { plan_date: cell.date, meal: cell.meal });
    } else {
      await api.moveRepeatDay(known.repeat.id, known.plan_date, cell.date, cell.meal);
    }
    return RELOAD;
  },

  /**
   * Plans a meal again on another cell, as a one-off with its own servings
   * and labels, whichever kind it is: the copy is the same meal again. Not
   * on its own cell, as a drop there does nothing.
   */
  async copy(meal: PlannedMeal, cell: CellRef): Promise<EditOutcome> {
    if (isOwnCell(meal, cell)) return NOTHING;
    const labelIds = meal.labels.map((l) => l.id);
    await api.addMealPlanEntry({
      plan_date: cell.date,
      meal: cell.meal,
      recipe_id: meal.recipe.id,
      ...(meal.servings !== null && { servings: meal.servings }),
      ...(labelIds.length > 0 && { label_ids: labelIds }),
    });
    return RELOAD;
  },

  /** Takes a meal off the plan; a repeated meal's from the days its scope says. */
  async remove(meal: PlannedMeal, scope?: Scope): Promise<EditOutcome> {
    const known = classify(meal);
    if (known.repeat === null) {
      await api.deleteMealPlanEntry(known.entry_id);
    } else {
      await api.removeRepeatDay(known.repeat.id, known.plan_date, scopeOf(meal, scope), today());
    }
    return RELOAD;
  },

  /**
   * Repeats a meal on these weekdays from its day on, or on its day alone
   * for null. A one-off starts repeating; a repeat's days change from this
   * day on, and Just this day ends it after this day. Every choice already
   * says from when it applies, so none asks. Choosing what a meal already
   * does changes nothing.
   */
  async setRepeat(meal: PlannedMeal, weekdays: number[] | null): Promise<EditOutcome> {
    if (sameWeekdays(meal.repeat?.weekdays ?? null, weekdays)) return NOTHING;
    const known = classify(meal);
    if (known.repeat === null) {
      // Just this day on a one-off is what it already is, caught above.
      if (weekdays === null) return NOTHING;
      await api.startRepeat(known.entry_id, weekdays, today());
    } else if (weekdays === null) {
      await api.stopRepeat(known.repeat.id, known.plan_date, today());
    } else {
      await api.changeRepeatDay(
        known.repeat.id,
        known.plan_date,
        { scope: "from", weekdays },
        today(),
      );
    }
    return RELOAD;
  },
};
