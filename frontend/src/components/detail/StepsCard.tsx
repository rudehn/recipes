import { Button, Card, CardHeader, cn } from "@rudehn/ui";
import { Link } from "react-router-dom";

import type { Meal } from "../../api";
import { MEALS } from "../planner/plan";
import { DETAIL_CARD } from "./IngredientsCard";

const AND = new Intl.ListFormat("en", { type: "conjunction" });

/** "For dinner", "For breakfast and lunch": the meals in the day's order. */
function forMeals(meals: Meal[]): string {
  return `For ${AND.format(MEALS.filter((meal) => meals.includes(meal)))}`;
}

/**
 * The recipe's steps, numbered, and at the foot the meals it is for and its
 * tags, each tag a way to the recipes that share it.
 */
export function StepsCard({
  steps,
  tags,
  meals,
}: {
  /** Verbatim, blank lines already dropped. */
  steps: string[];
  tags: string[];
  meals: Meal[];
}) {
  return (
    <Card as="section" className={DETAIL_CARD}>
      <CardHeader title="Steps" />
      {steps.length === 0 ? (
        <p className="m-0 border-t border-border pt-4 text-muted-foreground">No steps yet.</p>
      ) : (
        <ol aria-label="Steps" className="m-0 list-none p-0">
          {steps.map((step, i) => (
            <li key={i} className="flex gap-4 border-t border-border py-4 last:pb-0 phone:gap-3">
              {/* The list's own numbering is what a screen reader reads. */}
              <span
                aria-hidden="true"
                className={cn(
                  "grid size-6 shrink-0 place-items-center rounded-full bg-accent",
                  "text-xs font-semibold text-primary-text",
                )}
              >
                {i + 1}
              </span>
              <span className="min-w-0 break-words text-foreground">{step}</span>
            </li>
          ))}
        </ol>
      )}
      {(meals.length > 0 || tags.length > 0) && (
        <div className="mt-6 flex flex-col gap-3">
          {meals.length > 0 && (
            <p className="m-0 text-sm text-muted-foreground">{forMeals(meals)}</p>
          )}
          {tags.length > 0 && (
            <ul aria-label="Tags" className="m-0 flex list-none flex-wrap gap-2 p-0">
              {tags.map((tag) => (
                <li key={tag}>
                  <Button
                    variant="outline"
                    className={cn(
                      "h-(--control-height-comfortable) rounded-full font-normal",
                      "pointer-coarse:text-base",
                    )}
                    render={<Link to={`/recipes?tag=${encodeURIComponent(tag)}`} />}
                  >
                    {tag}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  );
}
