import { Button } from "@rudehn/ui";
import type { ReactNode, Ref } from "react";

import type { MergeSuggestion } from "../api";
import { recipeCount } from "../ingredients";

/**
 * A suggested merge, put as a question with its two answers.
 *
 * The app never merges by itself (ADR 10); turning a pair down costs one
 * tap and is remembered, which is the price of never guessing silently.
 * `merge` is the control that starts the merge: a link from the list, which
 * opens the ingredient's page with the preview, or a button on the page.
 *
 * A row of its caller's list (a `CARD_LIST` in a card): the question takes
 * the row while both fit, and the answers wrap under it, together, when not.
 * `dismissRef` is "Not the same", for a caller to move focus to it once
 * another row is turned down. `recipes`, the two ingredients' recipes
 * together, is what the merge would touch; a caller that knows only one
 * side's count leaves it out.
 */
export function SuggestionRow({
  suggestion,
  merge,
  onDismiss,
  dismissRef,
  recipes,
}: {
  suggestion: MergeSuggestion;
  merge: ReactNode;
  onDismiss: () => void;
  dismissRef?: Ref<HTMLButtonElement>;
  recipes?: number;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
      <span className="flex min-w-0 flex-col text-sm text-pretty wrap-anywhere">
        <span>
          <span className="font-medium">{suggestion.from_name}</span>{" "}
          <span className="text-muted-foreground">might be</span>{" "}
          <span className="font-medium">{suggestion.to_name}</span>
        </span>
        {recipes !== undefined && <span className="text-xs text-muted-foreground">{recipeCount(recipes)}</span>}
      </span>
      <span className="flex shrink-0 items-center gap-2">
        {merge}
        <Button ref={dismissRef} variant="ghost" onClick={onDismiss}>
          Not the same
        </Button>
      </span>
    </li>
  );
}
