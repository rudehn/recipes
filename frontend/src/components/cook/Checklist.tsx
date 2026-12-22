import { cn } from "@rudehn/ui";

import type { Ingredient } from "../../api";
import { formatQuantity } from "../../quantity";
import { NoteMark } from "../NoteMark";

/**
 * The ingredients as a checklist, amount then name. A ticked line dims but
 * stays readable, as it is still read back while cooking. The amounts take
 * the width the longest needs, so none wraps.
 */
export function Checklist({
  ingredients,
  checked,
  factor,
  onToggle,
}: {
  ingredients: Ingredient[];
  checked: number[];
  /** What the recipe's amounts are multiplied by for the servings cooked. */
  factor: number;
  onToggle: (id: number) => void;
}) {
  if (ingredients.length === 0) {
    return <p className="m-0 py-3 text-base text-muted-foreground">No ingredients listed.</p>;
  }
  return (
    <ul className="m-0 grid list-none grid-cols-[auto_max-content_minmax(0,1fr)] p-0">
      {ingredients.map((ing, i) => {
        const ticked = checked.includes(ing.id!);
        const quantity = ing.quantity != null ? ing.quantity * factor : null;
        const amount = formatQuantity(quantity, ing.unit);
        const box = `cook-line-${ing.id ?? i}`;
        return (
          <li
            key={ing.id ?? i}
            // The whole row ticks the line, as one label around it once did:
            // a click in its padding or beside a short name counts. The labels
            // tick it themselves, and the note's mark keeps its clicks.
            onClick={(e) => {
              if (!(e.target as Element).closest("label")) onToggle(ing.id!);
            }}
            className={cn(
              "col-span-3 grid cursor-pointer grid-cols-subgrid items-start gap-x-3 border-0 border-t border-solid border-border py-3 text-base leading-snug first:border-t-0",
              ticked ? "text-muted-foreground" : "text-foreground",
            )}
          >
            <label className="col-span-2 grid cursor-pointer grid-cols-subgrid items-start">
              <input
                id={box}
                type="checkbox"
                className="m-0 mt-0.5 size-5 cursor-pointer accent-primary checked:opacity-60"
                checked={ticked}
                onChange={() => onToggle(ing.id!)}
              />
              <span className="pr-3 font-semibold whitespace-nowrap">
                {amount || <span aria-hidden="true">-</span>}
              </span>
            </label>
            <span className="min-w-0 break-words">
              {/* A second label for the same box, so the name ticks it too,
                  while the note's mark stays outside both: reading the note
                  is not ticking the ingredient off, and the box's name is
                  the line, not the line and its note. */}
              <label htmlFor={box} className="cursor-pointer">
                {ing.name}
              </label>
              {ing.note && (
                <span className="ml-1 inline-block align-middle">
                  <NoteMark note={ing.note} name={ing.name} ingredientKey={ing.key} />
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
