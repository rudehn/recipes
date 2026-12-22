import { cn } from "@rudehn/ui";
import { Repeat } from "lucide-react";
import type { DragEvent, PointerEvent, ReactNode } from "react";
import { Link } from "react-router-dom";

import type { EntryCost, PlannedMeal } from "../../api";
import { RecipePhoto } from "../RecipeBits";
import { LabelPills } from "./LabelPills";
import { PlanFigure } from "./PlanFigure";
import { priced, servesOf } from "./plan";
import { startDrag, type Placing } from "./placing";
import { DETAIL, MEAL_LINK } from "./styles";

interface MealProps {
  meal: PlannedMeal;
  /** Shown dimmed, being none of the chosen label's, and as usable as any. */
  dimmed: boolean;
  /** Whether its day has passed. */
  past: boolean;
  /** The "⋯", with whatever it opens. */
  menu: ReactNode;
  /** Starts dragging the meal, or ends the drag with null; left out where nothing is dragged. */
  onDrag?: (placing: Placing | null) => void;
}

/**
 * The whole meal is what is picked up, wherever it is pressed, except in its
 * controls: there a press is for them, and a field inside anything draggable
 * could not have its text selected, since the browser drags the meal instead.
 * They are drawn elsewhere on the page, and still the meal's to React.
 * Decided afresh on each press, before the browser looks for something to
 * drag; React leaves the attribute be, its prop never changing.
 */
function dragged(meal: PlannedMeal, onDrag: MealProps["onDrag"]) {
  if (!onDrag) return {};
  return {
    draggable: true,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      event.currentTarget.draggable = event.currentTarget.contains(event.target as Node);
    },
    onDragStart: (event: DragEvent<HTMLElement>) => {
      // Only the meal's own drag: not text selected in its controls, which
      // the browser drags on its own and bubbles here.
      if (event.target !== event.currentTarget) return;
      startDrag(event, { kind: "meal", meal, copy: false }, onDrag);
    },
  };
}

/** "Serves 4", after the mark of a meal that repeats. */
function Serves({ meal }: { meal: PlannedMeal }) {
  const serves = servesOf(meal);
  return (
    <>
      {meal.repeat && (
        <span role="img" aria-label="Repeats" title="Repeats" className="inline-flex shrink-0">
          <Repeat aria-hidden="true" className="size-3" />
        </span>
      )}
      {serves !== null && <span className="whitespace-nowrap">Serves {serves}</span>}
    </>
  );
}

/** A planned meal in a day's column: its photo, title, servings and menu. */
export function MealCard({
  meal,
  dimmed,
  past,
  menu,
  onDrag,
  stretch,
}: MealProps & {
  /** Whether it is as tall as its row, to line up with the cards beside it. */
  stretch: boolean;
}) {
  return (
    <article
      {...dragged(meal, onDrag)}
      data-dimmed={dimmed ? "" : undefined}
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border border-solid border-border bg-card",
        stretch && "grow",
        onDrag && "cursor-grab",
        dimmed && "opacity-50",
      )}
    >
      {/* Dinners only: four rows of photos would be a week nobody could see whole. */}
      {meal.meal === "dinner" && (
        <RecipePhoto
          recipe={meal.recipe}
          decorative
          className={cn("pointer-events-none h-18", past && "opacity-70")}
        />
      )}
      <div className="flex grow flex-col gap-1 px-2.5 pt-2">
        <p className="m-0 text-sm font-medium">
          {/* Not a drag of its own: a link dragged is its address, which a
              drop elsewhere would open. */}
          <Link
            to={`/recipes/${meal.recipe.id}`}
            draggable={false}
            title={meal.recipe.title}
            className={cn(MEAL_LINK, "line-clamp-3", past && "text-muted-foreground")}
          >
            {meal.recipe.title}
          </Link>
        </p>
        <LabelPills labels={meal.labels} />
      </div>
      {/* A mouse's button is narrower, for "Serves 12" beside it in a narrow
          column; where even that is too narrow, the button goes under it. */}
      <div className="flex flex-wrap items-center justify-end pr-0.5 pb-0.5 pl-2.5 pointer-fine:[&_button]:w-7">
        <p className={cn(DETAIL, "flex min-w-fit flex-1 items-center gap-1")}>
          <Serves meal={meal} />
        </p>
        {menu}
      </div>
    </article>
  );
}

/** A planned meal as a row of a day's list, with what it costs. */
export function MealRow({
  meal,
  dimmed,
  past,
  menu,
  onDrag,
  cost,
}: MealProps & { cost: EntryCost | undefined }) {
  return (
    <article
      {...dragged(meal, onDrag)}
      data-dimmed={dimmed ? "" : undefined}
      className={cn("flex items-center gap-3", onDrag && "cursor-grab", dimmed && "opacity-50")}
    >
      {meal.meal === "dinner" && (
        <RecipePhoto
          recipe={meal.recipe}
          decorative
          className={cn("pointer-events-none size-14 shrink-0 rounded-md", past && "opacity-70")}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="m-0 text-base leading-snug font-medium">
          <Link
            to={`/recipes/${meal.recipe.id}`}
            draggable={false}
            className={cn(MEAL_LINK, "line-clamp-3", past && "text-muted-foreground")}
          >
            {meal.recipe.title}
          </Link>
        </p>
        <p className={cn(DETAIL, "flex items-center gap-1")}>
          <Serves meal={meal} />
          {servesOf(meal) !== null && priced(cost) && <span aria-hidden="true">·</span>}
          {priced(cost) && <PlanFigure cost={cost} />}
        </p>
        <LabelPills labels={meal.labels} />
      </div>
      {menu}
    </article>
  );
}
