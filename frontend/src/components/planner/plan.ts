import type {
  DayCost,
  EntryCost,
  Label,
  Meal,
  PlannedMeal,
  Scope,
} from "../../api";
import { formatDate, formatDay, fromISODate, toISODate } from "../../dates";
import type { MealChange } from "./mealEdits";
import type { CellRef, Placing } from "./placing";

export const MEALS: Meal[] = ["breakfast", "lunch", "dinner", "snack"];

/** A meal's name as a heading or a choice shows it. */
export const MEAL_LABELS: Record<Meal, string> = {
  breakfast: "Breakfast",
  lunch: "Lunch",
  dinner: "Dinner",
  snack: "Snack",
};

/** The meals of one day's one meal slot, keyed by cellKey. */
export type Cells = Map<string, PlannedMeal[]>;

/** Where a day's one meal slot is found in Cells. */
export const cellKey = (date: string, meal: Meal) => `${date}|${meal}`;

/** The meals grouped into their day's meal slots, in the order given. */
export function byCell(meals: PlannedMeal[]): Cells {
  const map: Cells = new Map();
  for (const e of meals) {
    const key = cellKey(e.plan_date, e.meal);
    map.set(key, [...(map.get(key) ?? []), e]);
  }
  return map;
}

/**
 * Which label's meals the planner shows. One label at a time, or none for
 * Everything; `unlabelled` keeps the meals with no label in view (dimmed)
 * while a label is selected.
 */
export interface LabelFilter {
  label: number | null;
  unlabelled: boolean;
}

export const EVERYTHING: LabelFilter = { label: null, unlabelled: true };

/** Reads the filter from the URL; anything unreadable is Everything. */
export function filterFromParams(p: URLSearchParams): LabelFilter {
  const id = Number(p.get("label"));
  if (!Number.isInteger(id) || id <= 0) return EVERYTHING;
  return { label: id, unlabelled: p.get("unlabelled") !== "0" };
}

/** Writes the filter into `p`, leaving out whatever is at its default. */
export function writeFilter(
  f: LabelFilter,
  p: URLSearchParams,
): URLSearchParams {
  p.delete("label");
  p.delete("unlabelled");
  if (f.label !== null) {
    p.set("label", String(f.label));
    if (!f.unlabelled) p.set("unlabelled", "0");
  }
  return p;
}

/**
 * The meals the filter shows, in the order given. With a label selected, its
 * meals show as usual, unlabelled ones show dimmed (unless switched off), and
 * meals carrying only other labels are left out.
 */
export function shownMeals(
  meals: PlannedMeal[],
  f: LabelFilter,
): { meal: PlannedMeal; dimmed: boolean }[] {
  if (f.label === null) return meals.map((meal) => ({ meal, dimmed: false }));
  const out: { meal: PlannedMeal; dimmed: boolean }[] = [];
  for (const meal of meals) {
    if (meal.labels.some((l) => l.id === f.label))
      out.push({ meal, dimmed: false });
    else if (f.unlabelled && meal.labels.length === 0)
      out.push({ meal, dimmed: true });
  }
  return out;
}

/** The labels a meal placed under this filter starts with, whichever way it is added. */
export const labelsForNew = (f: LabelFilter): number[] =>
  f.label === null ? [] : [f.label];

/** Whether a day (as an ISO date) is before today's. */
export const isPast = (iso: string, today: Date = new Date()) =>
  iso < toISODate(today);

/** A day's weekday as a repeat counts them: 0 is Monday, 6 is Sunday. */
export const weekdayOf = (iso: string) => (fromISODate(iso).getDay() + 6) % 7;

/** The weekdays' names, in a repeat's order: Monday is 0. */
export const WEEKDAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** A weekday in three letters: "Wed". */
export const shortWeekday = (weekday: number) =>
  WEEKDAY_NAMES[weekday].slice(0, 3);

const WEEKDAYS = [0, 1, 2, 3, 4];
export const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

/** Whether two sets of weekdays (or two nulls, for no repeat) are the same. */
export const sameWeekdays = (a: number[] | null, b: number[] | null) =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.length === b.length &&
    a.every((d, i) => d === b[i]));

/** The named choices for a meal on `own` weekday, in the Repeat menu's order. */
export const repeatPatterns = (
  own: number,
): { name: string; weekdays: number[] | null }[] => [
  { name: "Just this day", weekdays: null },
  { name: `Every ${WEEKDAY_NAMES[own]}`, weekdays: [own] },
  { name: "Weekdays", weekdays: WEEKDAYS },
  { name: "Every day", weekdays: EVERY_DAY },
];

/**
 * What a meal on `day` repeating on `weekdays` (null for not at all) is
 * called: one of the Repeat menu's choices, or the days themselves in short.
 */
export function repeatName(day: string, weekdays: number[] | null): string {
  return (
    repeatPatterns(weekdayOf(day)).find((p) =>
      sameWeekdays(p.weekdays, weekdays),
    )?.name ?? (weekdays ?? []).map(shortWeekday).join(", ")
  );
}

/** A day the way a repeat's choices name it: "Wed, Oct 28". */
export const dayName = (iso: string) => {
  const d = fromISODate(iso);
  return `${formatDay(d)}, ${formatDate(d)}`;
};

/**
 * What either layout can do to an entry already in a cell, handed to every
 * cell as one object.
 *
 * A repeated meal's changes and removal carry the owner's answer to Just this
 * day or From this day on, which a one-off's leave out (see usePendingEdit).
 */
export interface EntryActions {
  onRemove: (meal: PlannedMeal, scope?: Scope) => void;
  /** Steps a one-off meal's servings, saved as they are tapped. */
  onStepServings: (meal: PlannedMeal, delta: number) => void;
  /** Saves a change to a meal's servings or labels; answers whether it went through. */
  onChange: (
    meal: PlannedMeal,
    change: MealChange,
    scope?: Scope,
  ) => Promise<boolean>;
  /** Repeats a meal on these weekdays from its day on; null for its day alone. */
  onRepeat: (meal: PlannedMeal, weekdays: number[] | null) => void;
  /** Makes a label, answering it, or rejecting with the reason it was refused. */
  onCreateLabel: (name: string) => Promise<Label>;
  /** Starts placing a meal (moving or copying it) by a press on a cell. */
  onPlacing: (placing: Placing) => void;
  /** Starts dragging a meal off the plan, or ends a drag with null. */
  onDrag: (placing: Placing | null) => void;
}

/** A figure and how much of it is priced, which a day and a meal both carry. */
export type Costed = Pick<DayCost, "total" | "priced" | "total_lines">;

/** What each day and each planned meal costs, for the layouts to look up. */
export interface Costs {
  days: Map<string, DayCost>;
  entries: Map<string, EntryCost>;
}

export const money = (n: number) => `$${n.toFixed(2)}`;

/** Whether only some of a cost's ingredients are priced, making it a floor. */
export const isFloor = (cost: Costed) => cost.priced < cost.total_lines;

/** A cost in words, for its title and for a screen reader: "+" is not spoken. */
export function costLabel(cost: Costed): string {
  const ingredients = `ingredient${cost.total_lines === 1 ? "" : "s"}`;
  return (
    `${isFloor(cost) ? "at least " : ""}${money(cost.total)}, ` +
    `${cost.priced} of ${cost.total_lines} ${ingredients} priced`
  );
}

/** Whether a figure has anything priced in it to show. */
export const priced = (cost: Costed | undefined): cost is Costed =>
  cost !== undefined && cost.priced > 0;

export interface LayoutProps {
  days: Date[];
  byCell: Cells;
  costs: Costs;
  /** The keys of meals shown dimmed, which are otherwise as usable as any. */
  dimmed: Set<string>;
  /** Every label, for the meals' checklists. */
  labels: Label[];
  /** What can be done to the meals in the cells. */
  actions: EntryActions;
  /** Opens the picker on the day and meal that asked for it. */
  onAdd: (cell: CellRef) => void;
  /** What is being placed, while the cells are its targets; null otherwise. */
  placing: Placing | null;
  /** Puts what is being placed on the cell that was chosen. */
  onPlace: (cell: CellRef) => void;
  /** What is being dragged over the plan, while it is; null otherwise. */
  dragging: Placing | null;
  /** Puts what is being dragged on the cell it was let go on; Alt held copies a meal. */
  onDrop: (cell: CellRef, altKey: boolean) => void;
}
