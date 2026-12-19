import { Card, TextLink, cn } from "@rudehn/ui";
import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";

import type { Night } from "../../home";
import { WEEK_GRID, below } from "../../layout";
import { dayName } from "../../recipeDetail";
import { useMediaQuery } from "../../useMediaQuery";
import { RecipePhoto } from "../RecipeBits";
import { LONE_LINK, TITLE } from "./styles";

/**
 * The week's dinners, Monday to Sunday: seven photo cards side by side where
 * the planner's own week fits, and a row a night below that.
 *
 * Until the plan is loaded the nights stand with their dates alone, since an
 * empty one would otherwise read as an open night.
 */
export function WeekStrip({
  nights,
  loaded,
  suggestions,
  failure,
}: {
  nights: Night[];
  /** Whether the plan behind `nights` has arrived. */
  loaded: boolean;
  /** How many suggestions are waiting on the plan. */
  suggestions: number;
  /** In place of the nights, when the plan could not be loaded. */
  failure: ReactNode;
}) {
  const headingId = useId();
  const rows = useMediaQuery(below(WEEK_GRID));
  // The suggestions are the week's, not a night's, so they are said once.
  const firstOpen = loaded
    ? nights.find((n) => n.state !== "past" && n.dinner === null)?.date
    : undefined;

  return (
    <section aria-labelledby={headingId} aria-busy={!failure && !loaded} className="mt-8">
      <div className="mb-3 flex items-center justify-between gap-4">
        <h2 id={headingId} className={TITLE}>
          This week
        </h2>
        <TextLink
          render={<Link to="/plan" />}
          className={cn(LONE_LINK, "no-underline hover:underline")}
        >
          Open the plan
        </TextLink>
      </div>
      {failure ? (
        <Card>{failure}</Card>
      ) : (
        <ul
          aria-labelledby={headingId}
          className={cn(
            "m-0 list-none p-0",
            rows ? "flex flex-col gap-2" : "grid grid-cols-7 items-start gap-3",
          )}
        >
          {nights.map((night) => (
            <NightItem
              key={night.date}
              night={night}
              loaded={loaded}
              suggestions={night.date === firstOpen ? suggestions : 0}
              row={rows}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function NightItem({
  night: { date, state, dinner },
  loaded,
  suggestions,
  row,
}: {
  night: Night;
  loaded: boolean;
  suggestions: number;
  row: boolean;
}) {
  const past = state === "past";
  const tonight = state === "tonight";
  const open = loaded && !dinner;
  // A past night is muted by its colours, which stay readable, and not by
  // fading the whole card, which would take its small text below AA.
  const words = cn("m-0 text-sm font-medium", past ? "text-muted-foreground" : "text-foreground");
  const picture = row ? "size-14 shrink-0 rounded-sm" : "h-21";

  return (
    <li
      className={cn(
        "relative min-w-0 rounded-lg border border-border bg-card",
        "has-[a[data-cover]:focus-visible]:outline-2 has-[a[data-cover]:focus-visible]:outline-offset-2",
        "has-[a[data-cover]:focus-visible]:outline-ring",
        row ? "flex items-center gap-3 p-2 pr-4" : "flex flex-col overflow-hidden",
        open && !past && "border-dashed border-input",
        tonight && "border-2 border-solid border-primary",
      )}
    >
      {dinner && (
        <RecipePhoto
          recipe={dinner.recipe}
          decorative
          className={cn(picture, past && "opacity-70")}
        />
      )}
      {/* In a row an empty square keeps every night's words in one column. */}
      {!dinner && (row || !loaded) && (
        <div aria-hidden="true" className={cn(picture, "bg-muted")} />
      )}
      <div
        className={cn(
          "flex min-w-0 flex-1 flex-col",
          !row && open ? "gap-2 p-3" : "gap-0.5",
          !row && !open && "px-3 pt-2 pb-3",
        )}
      >
        <p
          className={cn(
            "m-0 text-xs font-medium",
            tonight ? "text-primary-text" : "text-muted-foreground",
          )}
        >
          {dayName(date)}
          {tonight && " · tonight"}
        </p>
        {!loaded && <div aria-hidden="true" className={row ? "h-5" : "h-10"} />}
        {dinner && (
          <p className={words}>
            {/* Stretched over the whole night, which makes all of it the
                place to press. */}
            <Link
              to={`/recipes/${dinner.recipe.id}`}
              state={{ from: "/" }}
              data-cover
              className={cn(
                "line-clamp-3 break-words outline-none hover:underline pointer-coarse:text-base",
                "after:absolute after:inset-0 after:content-['']",
              )}
            >
              {dinner.recipe.title}
            </Link>
          </p>
        )}
        {open && (
          <p className={cn(words, !past && "font-semibold")}>
            {past ? "No dinner planned" : "Open night"}
          </p>
        )}
        {suggestions > 0 && (
          <p className="m-0 text-xs text-muted-foreground">
            {suggestions} suggestion{suggestions === 1 ? "" : "s"} waiting on the plan
          </p>
        )}
        {suggestions > 0 && !row && <SeeIt />}
      </div>
      {suggestions > 0 && row && <SeeIt />}
    </li>
  );
}

function SeeIt() {
  return (
    <TextLink render={<Link to="/plan" />} className={cn(LONE_LINK, "shrink-0")}>
      See it
    </TextLink>
  );
}
