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
    <div className="scope-prompt" role="group" aria-label={text}>
      <p className="scope-question">{text}</p>
      <button type="button" className="scope-choice" onClick={() => choose("day")}>
        Just this day
      </button>
      {allowFrom && (
        <button type="button" className="scope-choice" onClick={() => choose("from")}>
          From {dayName(day)} on
        </button>
      )}
      <button type="button" className="scope-cancel" onClick={cancel}>
        Cancel
      </button>
    </div>
  );
}
