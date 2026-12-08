import { useCallback, useEffect, useRef, useState } from "react";

import type { PlannedMeal, Scope } from "../../api";
import type { Action } from "../../useAction";
import { asksScope, mealEdits, type EditOutcome, type MealChange } from "./mealEdits";
import { usePendingEdit } from "./usePendingEdit";

/**
 * A count as it is stored. The recipe's own count is null, so a later edit to
 * the recipe flows through to the meals planned from it.
 */
export const asStored = (meal: PlannedMeal, count: number) =>
  count === meal.recipe.servings ? null : count;

/** How long a repeated meal's taps must rest before they are asked about. */
export const SETTLE_MS = 800;

/**
 * One-off meals' servings, stepped a tap at a time and saved one write at a
 * time.
 *
 * A tap used to count from the servings the page last loaded, save, and
 * reload. Two taps inside one round trip both counted from four, so a meal
 * tapped up twice landed on five rather than six. Here a tap counts from the
 * tap before it and shows at once, before the server has answered.
 *
 * A meal has only one write out at a time, carrying the newest count when it
 * leaves, and a tap made meanwhile is sent when it lands. So an older count
 * can never land after a newer one, and a burst of taps costs two writes
 * rather than one each.
 *
 * A repeated meal's taps are held by its own card instead (see
 * useServingsStepper), as they wait on a question before anything is saved.
 */
export function usePlannedServings(
  run: Action["run"],
  settle: (outcome: EditOutcome) => void,
  reload: () => void,
) {
  // The count each meal has been stepped to and not yet saved. The ref is
  // what the next tap counts from, so taps between two renders still add up;
  // the state is the same map, for drawing.
  const stepped = useRef(new Map<string, number>());
  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  const saving = useRef(new Set<string>());

  // The page's newest callbacks, since a write can outlive the render that
  // sent it: one that fails after moving to another week reloads that week.
  const callbacks = useRef({ settle, reload });
  useEffect(() => {
    callbacks.current = { settle, reload };
  });

  function set(key: string, count: number | undefined) {
    const next = new Map(stepped.current);
    if (count === undefined) next.delete(key);
    else next.set(key, count);
    stepped.current = next;
    setCounts(next);
  }

  async function save(meal: PlannedMeal) {
    const key = meal.key;
    saving.current.add(key);
    let outcome: EditOutcome = { kind: "nothing" };
    let sent: number | undefined;
    let ok = true;
    // Looked at again after every write: a tap made while it was out goes next.
    while (ok && stepped.current.get(key) !== sent) {
      const count = stepped.current.get(key)!;
      sent = count;
      ok = await run(async () => {
        outcome = await mealEdits.change(meal, { servings: asStored(meal, count) });
      });
    }
    saving.current.delete(key);
    // In the same tick as the callback, so the count never flickers back to
    // the loaded one between the two.
    set(key, undefined);
    if (ok) callbacks.current.settle(outcome);
    // An earlier count in the burst may have landed, so the week is asked
    // for again rather than assumed to be what was loaded.
    else callbacks.current.reload();
  }

  /** Steps a one-off meal's servings, shown at once and saved behind. */
  function step(meal: PlannedMeal, delta: number) {
    const base =
      stepped.current.get(meal.key) ?? meal.servings ?? meal.recipe.servings;
    if (base == null) return;
    set(meal.key, Math.max(1, base + delta));
    if (!saving.current.has(meal.key)) void save(meal);
  }

  /** The meals with every count still being saved shown as it will be. */
  const shown = useCallback(
    (meals: PlannedMeal[]) =>
      counts.size === 0
        ? meals
        : meals.map((e) => {
            const count = counts.get(e.key);
            return count === undefined
              ? e
              : { ...e, servings: asStored(e, count) };
          }),
    [counts],
  );

  return { shown, step };
}

/**
 * One meal's servings stepper, in its card.
 *
 * A one-off's taps go to `stepOneOff`, which saves them as they come. A
 * repeated meal has a question to ask before it can save anything (Just this
 * day, or From this day on), and asking it on every tap would make a stepper
 * unusable. So its count is held here, shown but not saved, and proposed
 * once the taps have rested for SETTLE_MS; a tap meanwhile puts the question
 * away until they rest again, and taps that end where they began ask
 * nothing. A saved count stays on screen until the week comes back with the
 * meal, since the write answers nothing to draw instead.
 */
export function useServingsStepper(
  meal: PlannedMeal,
  stepOneOff: (meal: PlannedMeal, delta: number) => void,
  change: (meal: PlannedMeal, change: MealChange, scope?: Scope) => Promise<boolean>,
) {
  const [held, setHeld] = useState<{ count: number; landed: PlannedMeal | null } | null>(null);
  const pending = usePendingEdit();
  // The meal as last drawn, which a saved count waits to be replaced.
  const latest = useRef(meal);
  useEffect(() => {
    latest.current = meal;
  });

  // The week has come back: a saved count gives way to the meal as loaded.
  if (held?.landed && held.landed !== meal) setHeld(null);

  async function save(count: number, scope?: Scope) {
    const ok = await change(meal, { servings: asStored(meal, count) }, scope);
    // Unless it was stepped again since, which is newer than this answer.
    setHeld((h) =>
      h?.count !== count || h.landed ? h : ok ? { count, landed: latest.current } : null,
    );
  }

  function step(delta: number) {
    if (!asksScope(meal)) return stepOneOff(meal, delta);
    const base = held?.count ?? meal.servings ?? meal.recipe.servings;
    if (base == null) return;
    const count = Math.max(1, base + delta);
    if (asStored(meal, count) === meal.servings) {
      pending.withdraw();
      setHeld(null);
      return;
    }
    setHeld({ count, landed: null });
    pending.propose(
      {
        meal,
        ask: `Which days get ×${count}?`,
        commit: (scope) => void save(count, scope),
        cancel: () => setHeld(null),
      },
      { settle: SETTLE_MS },
    );
  }

  const count = held?.count ?? meal.servings ?? meal.recipe.servings;
  const stored = held ? asStored(meal, held.count) : meal.servings;
  return { count, overridden: stored != null, step, question: pending.question };
}
