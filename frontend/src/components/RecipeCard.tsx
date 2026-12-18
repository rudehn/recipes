import { Badge } from "@rudehn/ui";
import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

import type { RecipeSummary } from "../api";
import { costLine, timeLine, type WeekMark } from "../recipeCards";
import { RecipePhoto } from "./RecipeBits";

function markLabel(mark: WeekMark): string {
  switch (mark.kind) {
    case "planned":
      return `On the plan · ${mark.day}`;
    case "picked":
      return "Picked for this week";
    case "suggested":
      return "Suggested";
  }
}

/**
 * A recipe's line under its title: muted, and as long as it needs to be.
 * Wrapped pretty, so a phone's narrow column never leaves "priced" alone on a
 * line of its own.
 */
const LINE = "m-0 text-sm text-pretty text-muted-foreground";

/**
 * One recipe in the Recipes grid: its photo, its title, how long it takes and
 * what a serving costs, and whether this week already has it.
 *
 * The card is not one big link, so `action` can be a control of its own. The
 * title is the link, and its ::after is stretched over the whole card, which
 * makes all of it the place to click and to hover; the action sits above that
 * layer. On a phone the card is a row: the photo a column beside the text,
 * the action at the row's end.
 */
export function RecipeCard({
  recipe,
  mark,
  problem,
  onOpen,
  action,
}: {
  recipe: RecipeSummary;
  mark?: WeekMark;
  /**
   * What went wrong with the card's action, shown on the card: a failure
   * announced only at the page's top is lost to someone pressing far below it.
   */
  problem?: string;
  /** Called as the recipe is opened, before the app goes to it. */
  onOpen: () => void;
  action?: ReactNode;
}) {
  const time = timeLine(recipe);
  const cost = costLine(recipe.serving_cost);
  // The recipe page's way back returns to this search, not to an empty list.
  const { pathname, search } = useLocation();

  return (
    <article className="relative flex flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground shadow-sm transition-shadow duration-(--duration-base) hover:shadow-md has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-ring phone:flex-row phone:hover:shadow-sm">
      {/* On a phone the photo fills a column as tall as the row, out of the
          flow, so a tall photo cannot make the row taller to keep its shape. */}
      <div className="h-40 shrink-0 phone:relative phone:h-auto phone:min-h-26 phone:w-26">
        <RecipePhoto recipe={recipe} className="h-full phone:absolute phone:inset-0" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1 p-4 phone:justify-center phone:px-3 phone:py-2.5">
        {/* Its own family and tracking: the old heading rule would set the
            display serif. Words break where they can, and only a word too
            long for the card is split. */}
        <h2 className="m-0 mb-0.5 line-clamp-3 font-sans text-base font-semibold tracking-normal text-pretty break-words text-foreground">
          <Link
            to={`/recipes/${recipe.id}`}
            state={{ from: pathname + search }}
            onClick={onOpen}
            className="outline-none after:absolute after:inset-0 after:content-['']"
          >
            {recipe.title}
          </Link>
        </h2>
        {time && <p className={LINE}>{time}</p>}
        {cost && <p className={LINE}>{cost}</p>}
        {problem && <p className="m-0 text-sm text-pretty text-destructive-text">{problem}</p>}
        {mark && (
          <Badge variant="info" icon={false} className="mt-1.5 self-start">
            {markLabel(mark)}
          </Badge>
        )}
      </div>
      {action && (
        // Over the photo's bottom edge, as the board draws it; at the row's
        // end on a phone. Above the stretched link, so it takes its own clicks.
        <div className="absolute top-40 right-2 z-10 -translate-y-1/2 phone:static phone:flex phone:translate-y-0 phone:items-center phone:pr-2">
          {action}
        </div>
      )}
    </article>
  );
}
