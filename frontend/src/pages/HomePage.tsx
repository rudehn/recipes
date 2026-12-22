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
import {
  lookLine,
  rangeLabel,
  sentForWeek,
  staplesToBuy,
  stillToGet,
  toBuyCount,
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
const loadList = (day: string) => api.groceryList(weekOf(day).start, weekOf(day).end);
const loadPrices = (day: string) => api.groceryPrices(weekOf(day).start, weekOf(day).end);
const loadIngredients = (day: string) => api.listIngredients(weekOf(day));
const loadPicks = (day: string) => api.listPicks(weekOf(day).start);
const loadCart = (_day: string) => api.cartStatus();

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
  const { start, end } = weekOf(today);

  const plan = useLoadFor(today, loadPlan, BY_PAGE);
  const list = useLoadFor(today, loadList, BY_PAGE);
  const prices = useLoadFor(today, loadPrices, BY_PAGE);
  const picks = useLoadFor(today, loadPicks, BY_PAGE);
  const ingredients = useLoadFor(today, loadIngredients, BY_PAGE);
  const cart = useLoadFor(today, loadCart, BY_PAGE);

  const meals = plan.data;
  const dinner = meals && tonightsDinner(meals, today);
  const cost = useLoadFor(dinner?.recipe.id ?? null, loadCost, BY_PAGE);

  const loads = [plan, list, prices, picks, ingredients, cart, cost];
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
  const cartNow = settled(cart);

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
                  toGet: list.data && stillToGet(list.data, dinner.recipe.id),
                }
          }
        />
        <GroceriesCard
          range={rangeLabel(start, end)}
          failure={listFailure}
          toBuy={list.data && toBuyCount(list.data)}
          pricing={priced && priced.pricing}
          sentAt={cartNow && sentForWeek(list.data?.sent_at ?? null, start)}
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
