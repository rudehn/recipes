import { useCallback, useEffect, useRef, useState } from "react";

import type { PlannedMeal, Scope } from "../../api";
import { allowsFrom, asksScope } from "./mealEdits";

/** An edit to a meal, held while a repeated meal's question is asked. */
export interface Edit {
  meal: PlannedMeal;
  /** What is about to change, said as a question: "Which days get ×6?". */
  ask: string;
  /**
   * Makes the edit: a one-off's with no scope, a repeated meal's only ever
   * with the owner's answer.
   */
  commit: (scope?: Scope) => void;
  /** Puts back whatever was shown for the edit, when its question is cancelled. */
  cancel?: () => void;
}

/** The one question a repeated meal's edit asks: is it for this day, or from it on. */
export interface ScopeQuestion {
  /** What is about to change, said as a question. */
  text: string;
  /** The meal's day, ISO. */
  day: string;
  /** Whether From this day on is offered: not on a day that has passed. */
  allowFrom: boolean;
  choose: (scope: Scope) => void;
  cancel: () => void;
}

/**
 * An edit proposed for a meal, and the question it waits on.
 *
 * A one-off's edit is made at once, as it has nothing to ask. A repeated
 * meal's is held, and `question` asks Just this day or From this day on
 * until it is answered or cancelled. One edit is held at a time: proposing
 * another, or `withdraw`, lets the held one go unasked.
 *
 * `settle` waits that long before proposing, and each proposal meanwhile
 * starts the wait again, so a burst of taps asks once, after they rest.
 */
export function usePendingEdit() {
  const [held, setHeld] = useState<Edit | null>(null);
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(resting.current), []);

  /** Lets go of a waiting or held edit, unmade and without its cancel. */
  const withdraw = useCallback(() => {
    clearTimeout(resting.current);
    resting.current = undefined;
    setHeld(null);
  }, []);

  const propose = useCallback(
    (edit: Edit, { settle }: { settle?: number } = {}) => {
      withdraw();
      const now = () => {
        resting.current = undefined;
        if (asksScope(edit.meal)) setHeld(edit);
        else edit.commit();
      };
      if (settle === undefined) now();
      else resting.current = setTimeout(now, settle);
    },
    [withdraw],
  );

  const question: ScopeQuestion | null = held && {
    text: held.ask,
    day: held.meal.plan_date,
    allowFrom: allowsFrom(held.meal),
    choose: (scope) => {
      setHeld(null);
      held.commit(scope);
    },
    cancel: () => {
      setHeld(null);
      held.cancel?.();
    },
  };

  return { propose, withdraw, question };
}
