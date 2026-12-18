import { Badge, Card, CardHeader, Stepper, TextLink, cn } from "@rudehn/ui";
import type { Ref } from "react";

import type { CostLine, Ingredient, Recipe, RecipeCost } from "../../api";
import { ISSUE_LABELS } from "../../issues";
import { formatQuantity } from "../../quantity";
import { NoteMark } from "../NoteMark";

const money = (n: number) => `$${n.toFixed(2)}`;

/**
 * The ingredients and steps cards' shared edges: side by side they are cards
 * like any other, and on a phone they give back the page's padding and lose
 * their sides, so each runs edge to edge as a band of its own.
 */
export const DETAIL_CARD =
  "min-w-0 phone:-mx-4 phone:rounded-none phone:border-x-0 phone:px-4 phone:shadow-none";

/**
 * A row the app sent the reader to: an ingredient a grocery line stood for, or
 * a nutrition line "Needs a look" named. Tinted rather than recoloured, so it
 * is findable at a glance while still reading as a row like the rest; the
 * margins pay the padding back, so the columns stay in line, and the rules
 * that would run into the tint go. The scroll margin clears the sticky header,
 * and is what the page reads back to judge whether the row is in view. No
 * focus ring: the row is focused only because the app moved the reader here.
 */
export const MARKED_ROW = cn(
  "-mx-3 scroll-mt-22 rounded-md border-transparent bg-accent px-3 focus:outline-none",
  "[&+li]:border-t-transparent",
);

/**
 * A small piece of text that is a control: its hit area reaches past the
 * words, and on a touch screen the words are 16px like the app's other touch
 * text.
 */
const SMALL_CONTROL =
  "relative cursor-pointer after:absolute after:-inset-3 after:content-[''] pointer-coarse:text-base";

/**
 * The recipe's ingredients, scaled to the servings the stepper shows, each
 * with what it costs and the way to change how it is priced.
 */
export function IngredientsCard({
  recipe,
  cost,
  shownServings,
  onServings,
  highlighted,
  firstHighlightedRef,
  onPrice,
  phone,
}: {
  recipe: Recipe;
  /** Absent without pricing, or when the store could not be asked. */
  cost: RecipeCost | null | undefined;
  /** What the stepper shows; null while its field is cleared. */
  shownServings: number | null;
  onServings: (servings: number | null) => void;
  /** The ingredient ids a grocery line was followed here for. */
  highlighted: ReadonlySet<string>;
  /** Given to the first marked row, which the page brings into view. */
  firstHighlightedRef: Ref<HTMLLIElement>;
  /** Open the product picker for a line. */
  onPrice: (line: CostLine) => void;
  phone: boolean;
}) {
  const costLines = new Map((cost?.lines ?? []).map((l) => [l.ingredient_id, l]));
  const factor =
    shownServings != null && recipe.servings ? shownServings / recipe.servings : 1;

  // Undefined when the link named an ingredient this recipe no longer has,
  // which an edit between reading the grocery list and following it can do.
  const firstMarked = recipe.ingredients.find((ing) => highlighted.has(String(ing.id)))?.id;

  return (
    <Card as="section" className={DETAIL_CARD}>
      <CardHeader
        title="Ingredients"
        actions={
          recipe.servings != null ? (
            <Stepper
              label="Serves"
              showLabel={!phone}
              labelPosition="start"
              suffix={phone ? (shownServings === 1 ? " serving" : " servings") : undefined}
              value={shownServings}
              onValueChange={onServings}
              min={1}
              decrementLabel="Fewer servings"
              incrementLabel="More servings"
            />
          ) : undefined
        }
      />
      {recipe.ingredients.length === 0 ? (
        <p className="m-0 border-t border-border pt-4 text-muted-foreground">
          No ingredients listed.
        </p>
      ) : (
        // One grid shared by every row, so every name starts where the widest
        // amount ends and every cost lines up at the end; on a phone the cost
        // goes under its name and the grid has two columns.
        <ul
          aria-label="Ingredients"
          className={cn(
            "m-0 grid list-none gap-x-6 p-0",
            phone
              ? "grid-cols-[max-content_minmax(0,1fr)] gap-x-5"
              : "grid-cols-[max-content_minmax(0,1fr)_auto]",
          )}
        >
          {recipe.ingredients.map((ing) => {
            const marked = highlighted.has(String(ing.id));
            const line = costLines.get(ing.id!);
            const price = line && (
              <LineCost
                ingredient={ing}
                line={line}
                factor={factor}
                packageOf={
                  // A second line of a product already charged a whole
                  // package: costed in that package, so it names it.
                  line.in_package_of != null
                    ? recipe.ingredients.find((other) => other.id === line.in_package_of)
                    : undefined
                }
                onPrice={onPrice}
              />
            );
            return (
              <li
                key={ing.id}
                className={cn(
                  "col-span-full grid grid-cols-subgrid items-baseline border-t border-border py-3",
                  marked && MARKED_ROW,
                )}
                // Only the first gets the ref: a grocery line can point at two
                // rows of one recipe, and scrolling to each in turn would land
                // on the last rather than the first.
                ref={marked && ing.id === firstMarked ? firstHighlightedRef : undefined}
                // Not in the tab order - nothing here is a control. It takes
                // focus only because the app sent the cook to this row.
                tabIndex={marked ? -1 : undefined}
                aria-current={marked ? "true" : undefined}
              >
                {ing.quantity != null ? (
                  <span className="font-semibold whitespace-nowrap text-foreground">
                    {formatQuantity(ing.quantity * factor, ing.unit)}
                  </span>
                ) : (
                  // For the eye, which looks for an amount in the column; a
                  // screen reader reads the name alone.
                  <span aria-hidden="true" className="whitespace-nowrap text-muted-foreground">
                    -
                  </span>
                )}
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-foreground">
                    {/* One flex item, so the mark flows with the words: a word
                        joiner keeps it on the line of the last one, never on a
                        line of its own. */}
                    <span className="min-w-0 break-words">
                      {ing.name}
                      {ing.note && (
                        <>
                          {"\u2060"}
                          <NoteMark note={ing.note} name={ing.name} ingredientKey={ing.key} />
                        </>
                      )}
                    </span>
                    {ing.issue && (
                      // The reason this row will shop wrongly, where the fix
                      // is: the Edit button is at the top of the page.
                      <Badge variant="warning">{ISSUE_LABELS[ing.issue]}</Badge>
                    )}
                    {!ing.issue && line?.product && !line.product.in_stock && (
                      // Only a hand pick stays on an empty shelf: an automatic
                      // one is searched for again. Either way the row says so.
                      <Badge variant="warning">{ISSUE_LABELS.out_of_stock}</Badge>
                    )}
                  </span>
                  {phone && price && <span className="text-xs">{price}</span>}
                </div>
                {!phone && <span className="text-right text-sm">{price}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

/**
 * What a line costs, which opens the product it was priced as; or why it has
 * no cost, which opens the products to choose from when one could help.
 */
function LineCost({
  ingredient,
  line,
  factor,
  packageOf,
  onPrice,
}: {
  ingredient: Ingredient;
  line: CostLine;
  factor: number;
  packageOf: Ingredient | undefined;
  onPrice: (line: CostLine) => void;
}) {
  if (line.cost !== null) {
    return (
      <button
        type="button"
        className={cn(
          SMALL_CONTROL,
          "whitespace-nowrap text-muted-foreground tabular-nums hover:text-foreground hover:underline",
        )}
        // A whole package rather than the share used, because the amount
        // could not be related to the package. Said in the row rather than
        // folded silently into the total.
        title={
          packageOf
            ? `Costed in the package priced for ${packageOf.name}: one package covers both`
            : line.whole_package
              ? "Priced as a whole package: the amount could not be related to it"
              : undefined
        }
        aria-label={`${ingredient.name}: ${
          packageOf ? `in the same package as ${packageOf.name}` : money(line.cost * factor)
        }${line.product ? `, ${line.product.description}` : ""}. Choose a different product`}
        onClick={() => onPrice(line)}
      >
        {packageOf ? (
          "same package"
        ) : (
          <>
            {money(line.cost * factor)}
            {line.whole_package && <span className="text-xs"> whole</span>}
          </>
        )}
      </button>
    );
  }
  // No amount to price, or a line that has to be fixed in the recipe first:
  // no product would help, so it says so and offers nothing.
  if (ingredient.quantity == null || ingredient.issue) {
    // The size of the costs and buttons beside it, which grow on a touch screen.
    return (
      <span className="whitespace-nowrap text-muted-foreground pointer-coarse:text-base">
        Not priced
      </span>
    );
  }
  // Nothing priced it. Without this the row would say nothing at all, and
  // offer nothing to fix it with.
  return (
    <TextLink
      render={<button type="button" />}
      className={cn(SMALL_CONTROL, "whitespace-nowrap")}
      aria-label={`${ingredient.name}: not priced. Choose a product`}
      onClick={() => onPrice(line)}
    >
      {line.hand_picked ? "Not priced" : line.product ? "No price" : "No match"}
    </TextLink>
  );
}
