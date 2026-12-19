import { Button, cn } from "@rudehn/ui";
import { useId, type DragEvent } from "react";
import { Link } from "react-router-dom";

import type { PlanPick, SuggestionNote } from "../../api";
import { RecipePhoto } from "../RecipeBits";
import { PlanFigure } from "./PlanFigure";
import { startDrag, type Placing } from "./placing";
import { DETAIL, MEAL_LINK } from "./styles";

/** What a suggestion costs and why it is in the week, in one line; nothing until known. */
export function SuggestionWhy({ note }: { note: SuggestionNote | undefined }) {
  if (!note) return null;
  const { cost, priced, total_lines, reasons } = note;
  if (cost === null && reasons.length === 0) return null;
  return (
    <p className={cn(DETAIL, "text-pretty")}>
      {cost !== null && <PlanFigure cost={{ total: cost, priced, total_lines }} estimate />}
      {cost !== null && reasons.length > 0 && "\u00a0· "}
      {reasons.map((r) => r.text).join("\u00a0· ")}
    </p>
  );
}

/**
 * The week's next suggestion. It is for the open nights and not for one of
 * them (ADR 13): with one open night Add to plan puts it there, and with
 * several it is placed by pressing the night, the open ones marked.
 */
export function SuggestionCard({
  pick,
  note,
  nights,
  placing,
  adding,
  choosing,
  onAdd,
  onAnother,
  onDrag,
}: {
  pick: PlanPick;
  note: SuggestionNote | undefined;
  /** How many nights are open. */
  nights: number;
  /** Whether its night is being chosen. */
  placing: boolean;
  /** Whether it is on its way onto the plan. */
  adding: boolean;
  /** Whether another suggestion is being chosen, in its place or for the week. */
  choosing: boolean;
  onAdd: () => void;
  onAnother: () => void;
  onDrag: (placing: Placing | null) => void;
}) {
  const headingId = useId();
  const { recipe } = pick;
  const busy = adding || choosing;
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2
        id={headingId}
        className="m-0 font-sans text-base font-semibold tracking-normal text-foreground"
      >
        Suggestion for {nights} open night{nights === 1 ? "" : "s"}
      </h2>
      <article
        draggable={!busy}
        onDragStart={(event: DragEvent) =>
          startDrag(event, { kind: "recipe", recipe, suggestion: true }, onDrag)
        }
        className={cn(
          "overflow-hidden rounded-lg border border-solid border-border bg-card",
          !busy && "cursor-grab",
        )}
      >
        <RecipePhoto recipe={recipe} decorative className="pointer-events-none h-24" />
        <div className="flex flex-col gap-1 p-3">
          {/* Said as it changes: Another leaves the focus on its own button. */}
          <p className="m-0 text-sm font-semibold" aria-live="polite">
            <Link to={`/recipes/${recipe.id}`} draggable={false} className={MEAL_LINK}>
              {recipe.title}
            </Link>
          </p>
          <SuggestionWhy note={note} />
          <div className="mt-2 flex flex-wrap gap-1">
            <Button
              variant="secondary"
              className="px-3"
              aria-pressed={nights > 1 ? placing : undefined}
              aria-disabled={busy}
              onClick={() => !busy && onAdd()}
            >
              Add to plan
            </Button>
            <Button
              variant="ghost"
              className="px-3 [--button-ink:var(--primary-text)]"
              aria-disabled={busy}
              onClick={() => !busy && onAnother()}
            >
              Another
            </Button>
          </div>
        </div>
      </article>
    </section>
  );
}
