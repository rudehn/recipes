import { useCallback, useMemo, useRef, useState } from "react";

import { api, type PlannedMeal, type PlanPick, type SuggestionNote } from "../../api";
import { useAction } from "../../useAction";
import { useLoadFor } from "../../useLoadFor";
import { replacePick, waitingPicks } from "./week";

/** A week's picks and suggestions, and what can be done to them. */
export interface WeekPicks {
  /** The week's picks, or null until they are in. */
  picks: PlanPick[] | null;
  /** Why they could not be loaded. */
  error: string | null;
  /** The suggestions waiting to be put on the plan, in order. */
  waiting: PlanPick[];
  /** Why a suggestion is in the week, and what it costs; undefined until known. */
  noteOf: (pick: PlanPick) => SuggestionNote | undefined;
  /** Whether dinners can be suggested at all: not for a week that is over, nor until known. */
  offered: boolean;
  /** How many nights suggesting would fill: the open ones less the owner's own waiting picks. */
  toFill: number;
  /** Whether the last suggesting found fewer dinners than there were nights. */
  short: boolean;
  suggesting: boolean;
  /** Whether a suggestion is being turned down. */
  turning: boolean;
  /** Why the last write failed. */
  actionError: string | null;
  /** Forgets that failure. */
  clearError: () => void;
  add: (recipeId: number) => Promise<void>;
  suggest: () => Promise<void>;
  /** Turns a suggestion down for the week; the next best takes its place. */
  turnDown: (pick: PlanPick) => Promise<void>;
  /** Takes a pick off the list, leaving the plan as it is. */
  remove: (pick: PlanPick) => void;
}

/**
 * One week's picks and suggestions, for every part of the page that shows
 * them: the panel, its suggestion card and a phone's open nights.
 *
 * `meals` is the week's plan, null until it is in: until then nothing is
 * known to be waiting, since a suggestion may already be on it.
 */
export function useWeekPicks(
  week: string,
  meals: PlannedMeal[] | null,
  today: string,
): WeekPicks {
  const {
    data: picks,
    setData: setPicks,
    error,
    reload,
  } = useLoadFor(week, api.listPicks);

  const waiting = useMemo(
    () => (picks && meals ? waitingPicks(picks, meals) : []),
    [picks, meals],
  );

  // Asked again whenever the week's meals or picks change: placing a dinner
  // closes a night, and the reasons read the week as it now stands.
  const mealShape = meals?.map((m) => `${m.key}:${m.plan_date}:${m.meal}:${m.recipe.id}`).join(",");
  const pickShape = picks?.map((p) => `${p.id}:${p.suggested}`).join(",");
  const { data: suggestions } = useLoadFor(
    week,
    useCallback(
      (asked: string) => api.weekSuggestions(asked, today),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the shapes stand for meals and picks
      [today, mealShape, pickShape],
    ),
  );

  const action = useAction();
  // Suggesting and turning down both answer with the week's picks, so only one
  // is out at a time for a week; another week has its own. The ref is what a
  // second press in the same moment reads, and the state the same, for drawing.
  const choosing = useRef(new Map<string, "suggest" | "turn">());
  const [chosen, setChosen] = useState<ReadonlyMap<string, "suggest" | "turn">>(new Map());
  /** Starts choosing for this week, unless it already is. */
  function start(kind: "suggest" | "turn") {
    if (choosing.current.has(week)) return false;
    choosing.current = new Map(choosing.current).set(week, kind);
    setChosen(choosing.current);
    return true;
  }
  /** Ends choosing for the week it was started for, which may no longer be shown. */
  function end(forWeek: string) {
    const next = new Map(choosing.current);
    next.delete(forWeek);
    choosing.current = next;
    setChosen(next);
  }
  const suggesting = chosen.get(week) === "suggest";
  const turning = chosen.get(week) === "turn";

  // The nights the last suggestion was asked to fill, to say so when the box
  // had too few dinners for them. Only after a suggestion, never on load, and
  // kept with the week's shape, so placing a dinner or turning to another
  // week retires it.
  const shape = `${week}|${mealShape}`;
  const [shortOf, setShortOf] = useState<{ shape: string; nights: number } | null>(null);

  async function add(recipeId: number) {
    let saved: PlanPick | undefined;
    const ok = await action.run(async () => {
      saved = await api.addPick(week, recipeId);
    });
    if (!ok || !saved) return;
    const pick = saved;
    // The list never loaded, so there is nothing to add this one to.
    if (picks === null) return reload();
    // Picking a recipe twice answers the pick it already has, which is now
    // the owner's if it was a suggestion.
    setPicks((prev) =>
      prev?.some((p) => p.id === pick.id)
        ? prev.map((p) => (p.id === pick.id ? pick : p))
        : [...(prev ?? []), pick],
    );
  }

  async function suggest() {
    if (!start("suggest")) return;
    const asked = week;
    let answer: PlanPick[] | undefined;
    await action.run(async () => {
      answer = await api.suggestDinners(week, today);
    });
    end(asked);
    if (!answer) return;
    setPicks(answer);
    setShortOf(suggestions ? { shape, nights: suggestions.open_nights } : null);
  }

  async function turnDown(pick: PlanPick) {
    if (!start("turn")) return;
    const asked = week;
    setShortOf(null);
    const before = picks ?? [];
    await action.run(async () => {
      const after = await api.turnDownPick(pick.id, today);
      setPicks((now) => replacePick(before, now ?? [], after, pick.id));
    });
    end(asked);
  }

  function remove(pick: PlanPick) {
    setPicks((prev) => prev && prev.filter((p) => p.id !== pick.id));
    // A suggestion already placed is let go of the way an open one is turned
    // down; the server knows the difference.
    void action.run(
      () => (pick.suggested ? api.turnDownPick(pick.id, today) : api.removePick(pick.id)),
      reload,
    );
  }

  return {
    picks,
    error,
    waiting,
    noteOf: (pick) => suggestions?.notes[pick.id],
    offered: suggestions?.offered ?? false,
    toFill: suggestions?.open_nights ?? 0,
    short: shortOf !== null && shortOf.shape === shape && waiting.length < shortOf.nights,
    suggesting,
    turning,
    actionError: action.error,
    clearError: action.clear,
    add,
    suggest,
    turnDown,
    remove,
  };
}
