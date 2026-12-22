import { cn } from "@rudehn/ui";
import { useMemo } from "react";

import { api } from "../api";
import { GroceriesCard } from "../components/home/GroceriesCard";
import { HomeNotes } from "../components/home/HomeNotes";
import { TonightCard } from "../components/home/TonightCard";
import { WeekStrip } from "../components/home/WeekStrip";
import { LoadFailure } from "../components/LoadError";
import { waitingPicks } from "../components/planner/week";
import { fromISODate, thisWeek } from "../dates";
import { listRange, weekRanges } from "../groceryDates";
import {
  lookLine,
  nextWeekShop,
  rangeLabel,
  sentSummary,
  staplesToBuy,
  toBuyCount,
  tonightGroceries,
  tonightsDinner,
  weekNights,
} from "../home";
import { WEEK_GRID, below } from "../layout";
import { useKeepFresh } from "../useKeepFresh";
import { useLoadFor } from "../useLoadFor";
import { useMediaQuery } from "../useMediaQuery";
import { useToday } from "../useToday";

/** The week around a day, as the backend's range. */
const weekOf = (day: string) => thisWeek(fromISODate(day));

// What the page asks for on a day. All of it is the day's, the week's loads and
// those that take no date alike, so a tablet left open overnight asks again in
// the morning rather than showing yesterday's list.
const loadPlan = (day: string) => api.listMealPlan(weekOf(day).start, weekOf(day).end);
// The list is the one the Groceries page opens on: from today, not from the Monday gone by.
const listOf = (day: string) => listRange(weekOf(day).start, day);
const loadList = (day: string) => api.groceryList(listOf(day).start, listOf(day).end);
const loadPrices = (day: string) => api.groceryPrices(listOf(day).start, listOf(day).end);
// Next week's list is a garnish beside them: it asks the same as the page it links to.
const loadNext = (day: string) => {
  const { start, end } = weekRanges(day).nextWeek;
  return api.groceryList(start, end);
};
const loadIngredients = (day: string) => api.listIngredients(weekOf(day));
const loadPicks = (day: string) => api.listPicks(weekOf(day).start);

/** A recipe's cost; nothing to ask when there is no recipe. */
const loadCost = async (recipeId: number | null) =>
  recipeId === null ? null : api.recipeCost(recipeId);

/** When to ask again is `useKeepFresh`'s to say, for all of the loads together. */
const BY_PAGE = { repair: false };

/**
 * A load's answer where not having one yet differs from having none: undefined until it
 * first settles. One that failed stays null while it is tried again, so no room opens
 * for a line that may not come.
 */
const settled = <T,>(load: { data: T | null; error: string | null; loading: boolean }) =>
  load.data ?? (load.loading && load.error === null ? undefined : null);

/**
 * Home: what is tonight, what is left to get, and the week around it.
 *
 * The plan and the grocery list are the page. Everything else (prices, the
 * cart, picks, ingredients, what tonight costs) is asked for beside them,
 * fills its own line in when it answers, and leaves it out when it fails.
 * Nothing not yet known is drawn as an answer, and a failure says so.
 */
export default function HomePage() {
  const today = useToday();
  const { start, end } = listOf(today);
  const nextWeek = weekRanges(today).nextWeek;

  const plan = useLoadFor(today, loadPlan, BY_PAGE);
  const list = useLoadFor(today, loadList, BY_PAGE);
  const prices = useLoadFor(today, loadPrices, BY_PAGE);
  const picks = useLoadFor(today, loadPicks, BY_PAGE);
  const ingredients = useLoadFor(today, loadIngredients, BY_PAGE);
  const next = useLoadFor(today, loadNext, BY_PAGE);

  const meals = plan.data;
  const dinner = meals && tonightsDinner(meals, today);
  const cost = useLoadFor(dinner?.recipe.id ?? null, loadCost, BY_PAGE);

  const loads = [plan, list, next, prices, picks, ingredients, cost];
  useKeepFresh(today, loads);
  // One outage usually fails them all, and only two have a button to say so.
  const tryAgain = () => {
    for (const load of loads) if (load.error !== null) load.reload();
  };

  const nights = useMemo(() => weekNights(meals ?? [], today), [meals, today]);
  const look = useMemo(
    () => ingredients.data && lookLine(ingredients.data.ingredients),
    [ingredients.data],
  );
  const stacked = useMediaQuery(below(WEEK_GRID));

  const planFailure = !meals && plan.error && (
    <LoadFailure
      inCard
      what="your plan"
      message={plan.error}
      onRetry={tryAgain}
      showing={false}
    />
  );
  const listFailure = !list.data && list.error && (
    <LoadFailure
      inCard
      what="your grocery list"
      message={list.error}
      onRetry={tryAgain}
      showing={false}
    />
  );

  const priced = settled(prices);
  const nextNow = settled(next);
  const nextShop = nextNow && nextWeekShop(nextNow);

  return (
    // The app's face for all of it, over the old page font the body still sets.
    <div className="font-sans tracking-normal">
      {/* The board draws no title: the top bar says where this is. */}
      <h1 className="sr-only">Home</h1>
      <div
        className={cn(
          "grid gap-5 phone:gap-3",
          stacked ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_--spacing(85)]",
        )}
      >
        <TonightCard
          today={today}
          failure={planFailure}
          dinner={
            meals === null
              ? undefined
              : dinner && {
                  meal: dinner,
                  more: nights.find((n) => n.state === "tonight")?.more ?? 0,
                  cost: cost.data,
                  toGet: list.data && tonightGroceries(list.data, dinner.recipe.id, today),
                }
          }
        />
        <GroceriesCard
          range={rangeLabel(start, end)}
          failure={listFailure}
          toBuy={list.data && toBuyCount(list.data)}
          pricing={priced && priced.pricing}
          sent={list.data && sentSummary(list.data)}
          next={nextShop && { ...nextShop, ...nextWeek }}
        />
      </div>
      {/* Without the plan there is no week to show, and Tonight has said so. */}
      {!planFailure && (
        <WeekStrip
          nights={nights}
          loaded={meals !== null}
          suggestions={meals && picks.data ? waitingPicks(picks.data, meals).length : 0}
        />
      )}
      <HomeNotes out={list.data ? staplesToBuy(list.data) : []} look={look} />
    </div>
  );
}
