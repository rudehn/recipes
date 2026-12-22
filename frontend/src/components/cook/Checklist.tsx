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
        return (
          <li
            key={ing.id ?? i}
            className="col-span-3 grid grid-cols-subgrid items-start border-0 border-t border-solid border-border first:border-t-0"
          >
            <label
              className={cn(
                "col-span-3 grid cursor-pointer grid-cols-subgrid items-start gap-x-3 py-3 text-base leading-snug",
                ticked ? "text-muted-foreground" : "text-foreground",
              )}
            >
              <input
                type="checkbox"
                className="m-0 mt-0.5 size-5 cursor-pointer accent-primary checked:opacity-60"
                checked={ticked}
                onChange={() => onToggle(ing.id!)}
              />
              <span className="pr-3 font-semibold whitespace-nowrap">
                {formatQuantity(quantity, ing.unit) || "-"}
              </span>
              <span className="min-w-0 break-words">
                {ing.name}
                {/* Beside the name, not in the label: reading the note is not
                    ticking the ingredient off. */}
                {ing.note && (
                  <span className="ml-1 inline-block align-middle" onClick={(e) => e.preventDefault()}>
                    <NoteMark note={ing.note} name={ing.name} ingredientKey={ing.key} />
                  </span>
                )}
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
