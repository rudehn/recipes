import { Card, TextLink } from "@rudehn/ui";
import type { ReactNode } from "react";

import type { RecipeCost, RecipeNutrition } from "../../api";
import { costLines, nutritionLines } from "../../recipeDetail";

/** One card: what it is about, its figure, and what is behind the figure. */
function SummaryCard({
  label,
  headline,
  detail,
  children,
}: {
  label: string;
  headline: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <Card className="flex min-w-0 flex-col gap-0.5 p-4 phone:p-3">
      <p className="m-0 text-xs font-medium text-muted-foreground">{label}</p>
      <p className="m-0 text-lg font-semibold text-foreground">{headline}</p>
      <p className="m-0 text-sm text-pretty text-muted-foreground phone:text-xs">{detail}</p>
      {children}
    </Card>
  );
}

/**
 * What a serving costs and what is in it, side by side under the actions.
 *
 * A card with nothing to say is left out rather than drawn empty, and the
 * other keeps its half of the row: a cost of "$0.00" would read as free, and
 * nutrition for a recipe with nothing measured would read as none.
 */
export function SummaryCards({
  cost,
  nutrition,
  shownServings,
  recipeServings,
  phone,
  onExplain,
}: {
  cost: RecipeCost | null;
  nutrition: RecipeNutrition | null;
  /** The servings the ingredient amounts are shown for, which the cost scales with. */
  shownServings: number | null;
  recipeServings: number | null;
  phone: boolean;
  /** Open the nutrition breakdown and bring it into view. */
  onExplain: () => void;
}) {
  const priced = cost !== null && cost.priced > 0 ? cost : null;
  const costText = priced && costLines(priced, shownServings, recipeServings, phone);
  const nutritionText = nutrition && nutritionLines(nutrition, phone);
  if (!costText && !nutritionText) return null;

  return (
    <div className="mt-2 grid grid-cols-2 gap-3 phone:gap-2">
      {priced && costText && (
        <SummaryCard label={phone ? "Cost" : `Cost at ${priced.store.name}`} {...costText} />
      )}
      {nutrition && nutritionText && (
        <SummaryCard label="Per serving" {...nutritionText}>
          {/* A button drawn as a link: it opens the breakdown further down
              this page rather than going anywhere. On a touch screen its hit
              area reaches past the words, so the card keeps the board's size. */}
          <TextLink
            render={<button type="button" onClick={onExplain} />}
            className="relative mt-0.5 self-start text-sm after:absolute after:-inset-3 after:content-[''] pointer-coarse:text-base"
          >
            {nutrition.per_serving ? "Breakdown" : "See why"}
          </TextLink>
        </SummaryCard>
      )}
    </div>
  );
}
