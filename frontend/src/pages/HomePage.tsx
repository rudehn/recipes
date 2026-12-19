import { cn } from "@rudehn/ui";
import { useMemo } from "react";

import { api } from "../api";
import { GroceriesCard } from "../components/home/GroceriesCard";
import { HomeNotes } from "../components/home/HomeNotes";
import { TonightCard } from "../components/home/TonightCard";
import { WeekStrip } from "../components/home/WeekStrip";
import { LoadFailure } from "../components/LoadError";
import { fromISODate, thisWeek } from "../dates";
import {
  lookLine,
  rangeLabel,
  stillToGet,
  toBuyCount,
  tonightsDinner,
  waitingSuggestions,
  weekNights,
} from "../home";
import { WEEK_GRID, below } from "../layout";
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
const loadStaples = (_day: string) => api.listPantry();

/** A recipe's cost; nothing to ask when there is no recipe. */
const loadCost = async (recipeId: number | null) =>
  recipeId === null ? null : api.recipeCost(recipeId);

/**
 * A load's answer where not having one yet differs from having none: undefined until it
 * settles.
 */
const settled = <T,>({ data, loading }: { data: T | null; loading: boolean }) =>
  data ?? (loading ? undefined : null);

/**
 * Home: what is tonight, what is left to get, and the week around it.
 *
 * The plan and the grocery list are the page. Everything else (prices, the
 * cart, picks, staples, ingredients, what tonight costs) is asked for beside
 * them, fills its own line in when it answers, and leaves it out when it
 * fails. Nothing not yet known is drawn as an answer, and a failure says so.
 */
export default function HomePage() {
  const today = useToday();
  const { start, end } = weekOf(today);

  const plan = useLoadFor(today, loadPlan);
  const list = useLoadFor(today, loadList);
  const prices = useLoadFor(today, loadPrices);
  const picks = useLoadFor(today, loadPicks);
  const ingredients = useLoadFor(today, loadIngredients);
  const cart = useLoadFor(today, loadCart);
  const pantry = useLoadFor(today, loadStaples);

  const meals = plan.data;
  const dinner = meals && tonightsDinner(meals, today);
  const cost = useLoadFor(dinner?.recipe.id ?? null, loadCost);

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
      onRetry={plan.reload}
      showing={false}
    />
  );
  const listFailure = !list.data && list.error && (
    <LoadFailure
      inCard
      what="your grocery list"
      message={list.error}
      onRetry={list.reload}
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
          lastSentAt={cartNow && cartNow.last_sent_at}
        />
      </div>
      {/* Without the plan there is no week to show, and Tonight has said so. */}
      {!planFailure && (
        <WeekStrip
          nights={nights}
          loaded={meals !== null}
          suggestions={meals && picks.data ? waitingSuggestions(picks.data, meals) : 0}
        />
      )}
      <HomeNotes
        out={(pantry.data ?? []).filter((p) => !p.in_stock).map((p) => p.name)}
        look={look}
      />
    </div>
  );
}
