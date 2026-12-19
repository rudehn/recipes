/** The ingredients as the form edits them: text in each field, in rows that can move. */

import type { Ingredient } from "../../api";
import { formatAmount } from "../../quantity";

export interface IngredientDraft {
  /** The row's own, for as long as the form is open: rows move, so their place is not one. */
  id: number;
  quantity: string;
  unit: string;
  name: string;
  /** The line as imported, carried through untouched so it is not lost on save. */
  source_line: string | null;
}

let lastRowId = 0;

export function emptyRow(): IngredientDraft {
  return { id: ++lastRowId, quantity: "", unit: "", name: "", source_line: null };
}

/** Ingredients as editable text, quantities shown as the fractions the rest of
 *  the app displays so editing a recipe doesn't turn "¾" into "0.75". */
export function toRows(ingredients: Omit<Ingredient, "id">[]): IngredientDraft[] {
  if (ingredients.length === 0) return [emptyRow()];
  return ingredients.map((i) => ({
    id: ++lastRowId,
    quantity: i.quantity != null ? formatAmount(i.quantity) : "",
    unit: i.unit ?? "",
    name: i.name,
    source_line: i.source_line ?? null,
  }));
}
