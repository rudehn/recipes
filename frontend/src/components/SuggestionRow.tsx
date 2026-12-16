import { Button } from "@rudehn/ui";
import type { ReactNode, Ref } from "react";

import type { MergeSuggestion } from "../api";
import { capitalized } from "../text";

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
 * another row is turned down.
 */
export function SuggestionRow({
  suggestion,
  merge,
  onDismiss,
  dismissRef,
}: {
  suggestion: MergeSuggestion;
  merge: ReactNode;
  onDismiss: () => void;
  dismissRef?: Ref<HTMLButtonElement>;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-3 first:pt-0 last:pb-0">
      <span className="min-w-0 text-sm text-pretty wrap-anywhere">
        {capitalized(suggestion.from_name)} and {suggestion.to_name} look like the same thing to buy.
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
