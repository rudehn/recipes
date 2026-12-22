import { Button } from "@rudehn/ui";
import { Link } from "react-router-dom";

import type { PlanPick, SuggestionNote } from "../../api";
import { formatWeekday, fromISODate } from "../../dates";
import { RecipePhoto } from "../RecipeBits";
import { SuggestionWhy } from "./SuggestionCard";
import { DETAIL, MEAL_LINK } from "./styles";

/** A suggestion shown on one of a phone's open nights, to put there with one tap. */
export interface NightOffer {
  pick: PlanPick;
  note: SuggestionNote | undefined;
}

export function NightSuggestion({
  date,
  offer: { pick, note },
  busy,
  onAdd,
  onAnother,
  onPickMyself,
}: {
  /** The open night, ISO. */
  date: string;
  offer: NightOffer;
  /** Whether a suggestion is being added or turned down. */
  busy: boolean;
  onAdd: () => void;
  onAnother: () => void;
  onPickMyself: () => void;
}) {
  const { recipe } = pick;
  const link = "[--button-ink:var(--primary-text)]";
  return (
    <div className="flex flex-col gap-2 pr-2">
      <div className="flex overflow-hidden rounded-lg border border-solid border-border bg-card">
        <RecipePhoto recipe={recipe} decorative className="h-auto min-h-24 w-22 shrink-0" />
        <div className="min-w-0 flex-1 px-3 py-2.5">
          <p className={DETAIL}>Suggested for the open night</p>
          <p className="m-0 text-base leading-snug font-semibold" aria-live="polite">
            <Link to={`/recipes/${recipe.id}`} className={MEAL_LINK}>
              {recipe.title}
            </Link>
          </p>
          <SuggestionWhy note={note} />
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          variant="secondary"
          className="flex-1 px-2"
          aria-disabled={busy}
          onClick={() => !busy && onAdd()}
        >
          Add to {formatWeekday(fromISODate(date))}
        </Button>
        <Button
          variant="ghost"
          className={`${link} px-3`}
          aria-disabled={busy}
          onClick={() => !busy && onAnother()}
        >
          Another
        </Button>
        <Button variant="ghost" className={`${link} px-3`} onClick={onPickMyself}>
          Pick myself
        </Button>
      </div>
    </div>
  );
}
