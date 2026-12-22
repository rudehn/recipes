import { Button } from "@rudehn/ui";

import { dayName } from "./plan";
import type { ScopeQuestion } from "./usePendingEdit";

/**
 * The one question a change to a repeated meal asks: is it for this day, or
 * for this day and every one after it.
 *
 * A day that has passed only offers itself, since a repeat never changes the
 * past; changing that one day still records what was really eaten.
 */
export function ScopePrompt({ question }: { question: ScopeQuestion }) {
  const { text, day, allowFrom, choose, cancel } = question;
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={text}>
      <p className="m-0 text-sm text-pretty text-foreground">{text}</p>
      <Button variant="outline" data-first onClick={() => choose("day")}>
        Just this day
      </Button>
      {allowFrom && (
        <Button variant="outline" onClick={() => choose("from")}>
          From {dayName(day)} on
        </Button>
      )}
      <Button variant="ghost" onClick={cancel}>
        Cancel
      </Button>
    </div>
  );
}
