import { Button, cn } from "@rudehn/ui";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { Meal, PlannedMeal, PlanPick } from "../../api";
import { formatDate, formatDay, toISODate } from "../../dates";
import { dayName } from "../../recipeDetail";
import { FULL_BLEED } from "../detail/styles";
import { MealRow } from "./MealCard";
import { MealMenu, MealMenuButton } from "./MealMenu";
import { NightSuggestion, type NightOffer } from "./NightSuggestion";
import { PlanCell } from "./PlanCell";
import { PlanFigure } from "./PlanFigure";
import { MEAL_LABELS, cellKey, priced, type LayoutProps } from "./plan";
import { cellDrop, cellTarget, type CellRef } from "./placing";
import { KEY, PLAIN_LIST } from "./styles";
import { foldedLine } from "./week";

/** What a phone's open nights offer, where no panel beside the week does. */
export interface OpenNights {
  /** The suggestion each open night shows. */
  offers: Map<string, NightOffer>;
  /** Whether one is being added or turned down. */
  busy: boolean;
  onAdd: (date: string, pick: PlanPick) => void;
  onAnother: (pick: PlanPick) => void;
  /** Suggests dinners for the week; null when there is nothing to ask for. */
  onSuggest: (() => void) | null;
  suggesting: boolean;
}

/**
 * The same week as a list of days, the way a phone is read.
 *
 * It opens at today: the days before it are done with, so each is a line of
 * its own until it is pressed. A week with no today in it has none to fold.
 */
export function DayAgenda({
  days,
  today,
  loaded,
  slots,
  byCell,
  open,
  costs,
  dimmed,
  actions,
  onStartPlacing,
  onDrag,
  onAdd,
  placing,
  onPlace,
  dragging,
  onDrop,
  onOpen,
  nights,
  reveal = null,
  planned,
}: LayoutProps & {
  /** How many meals each day has, shown or not. */
  planned: ReadonlyMap<string, number>;
  /** Opens a meal's sheet, where its controls have no room beside it (a phone). */
  onOpen?: (meal: PlannedMeal) => void;
  /** What open nights offer; left out where the panel beside the week does. */
  nights?: OpenNights;
  /**
   * Where something was just put, whose day is brought into view. Each is a
   * new one, so putting two on the same day brings it back twice.
   */
  reveal?: CellRef | null;
}) {
  const items = useRef(new Map<string, HTMLElement>());
  const folds = days.some((d) => toISODate(d) === today);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());

  // Something put on a folded day opens it, or it would seem to have gone.
  const [revealed, setRevealed] = useState(reveal);
  if (reveal !== revealed) {
    setRevealed(reveal);
    if (reveal) setUnfolded((u) => new Set(u).add(reveal.date));
  }
  useEffect(() => {
    const item = reveal && items.current.get(reveal.date);
    if (!item) return;
    item.scrollIntoView({ block: "nearest" });
    // What was pressed to put it there may have gone with the open night.
    if (document.activeElement === document.body) item.focus({ preventScroll: true });
  }, [reveal]);

  const toggle = (iso: string) =>
    setUnfolded((u) => {
      const next = new Set(u);
      if (!next.delete(iso)) next.add(iso);
      return next;
    });
  const forOpenNights = placing?.kind === "recipe" && placing.suggestion;
  const firstOpen = days.map(toISODate).find((iso) => open.has(iso));

  /** What a slot with nothing in it shows. */
  function empty(iso: string, meal: Meal): ReactNode {
    const ref = { date: iso, meal };
    if (meal !== "dinner" || !open.has(iso)) {
      return (
        <Button
          variant="ghost"
          className="self-start px-0 [--button-ink:var(--primary-text)]"
          aria-label={`Add ${meal}, ${dayName(iso)}`}
          onClick={() => onAdd(ref)}
        >
          <Plus aria-hidden="true" />
          Add {meal}
        </Button>
      );
    }
    const offer = nights?.offers.get(iso);
    if (nights && offer) {
      return (
        <NightSuggestion
          date={iso}
          offer={offer}
          busy={nights.busy}
          onAdd={() => nights.onAdd(iso, offer.pick)}
          onAnother={() => nights.onAnother(offer.pick)}
          onPickMyself={() => onAdd(ref)}
        />
      );
    }
    // Suggesting fills the whole week, so it is offered once.
    const suggest = iso === firstOpen ? nights?.onSuggest : null;
    return (
      <div className="flex flex-wrap items-center gap-2 pr-2">
        <p
          className={cn(
            "m-0 mr-auto text-base font-medium text-foreground",
            suggest && "basis-full",
          )}
        >
          Open night
        </p>
        {suggest && (
          <Button variant="secondary" className="flex-1" aria-disabled={nights?.suggesting} onClick={suggest}>
            {nights?.suggesting ? "Suggesting…" : "Suggest dinners"}
          </Button>
        )}
        <Button
          variant="outline"
          aria-label={`Add dinner, ${dayName(iso)}`}
          onClick={() => onAdd(ref)}
        >
          <Plus aria-hidden="true" />
          Add dinner
        </Button>
      </div>
    );
  }

  return (
    <ol
      data-layout="agenda"
      aria-label="The week"
      aria-busy={!loaded}
      className={cn(
        PLAIN_LIST,
        "overflow-clip rounded-lg border border-solid border-border bg-card",
        "phone:rounded-none phone:border-x-0 phone:border-t-0",
        FULL_BLEED,
      )}
    >
      {days.map((d) => {
        const iso = toISODate(d);
        const isToday = iso === today;
        const past = iso < today;
        const folded = folds && past && !unfolded.has(iso);
        const meals = slots.flatMap((meal) => byCell.get(cellKey(iso, meal)) ?? []);
        const cost = costs.days.get(iso);
        const name = isToday ? "Today" : formatDay(d);
        return (
          <li
            key={iso}
            data-day={iso}
            aria-current={isToday ? "date" : undefined}
            tabIndex={-1}
            ref={(item) => {
              if (item) items.current.set(iso, item);
              else items.current.delete(iso);
            }}
            className={cn(
              "relative border-0 border-t border-solid border-border outline-none first:border-t-0",
              "pr-2 pl-4 phone:pl-(--legacy-page-gutter-left)",
              "scroll-mt-(--legacy-topbar-clearance)",
              "phone:scroll-mb-[calc(var(--legacy-tabbar)+env(safe-area-inset-bottom)+1rem)]",
              isToday &&
                "bg-accent before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary",
            )}
          >
            <h2
              className={cn(
                "m-0 flex items-center gap-2 font-sans text-xs tracking-normal",
                !(folds && past) && "pt-3 pr-2",
                isToday ? "font-semibold text-accent-foreground" : "text-muted-foreground",
              )}
            >
              {folds && past ? (
                <button
                  type="button"
                  aria-expanded={!folded}
                  onClick={() => toggle(iso)}
                  className={cn(
                    "-ml-1 flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1",
                    "text-left outline-ring focus-visible:outline-2",
                    folded ? "font-normal" : "font-semibold",
                  )}
                >
                  {folded ? (
                    <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
                  ) : (
                    <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {name} · {folded ? (loaded ? foldedLine(meals, planned.get(iso) ?? 0) : formatDate(d)) : formatDate(d)}
                  </span>
                </button>
              ) : (
                <span className="flex-1 font-semibold">
                  {name} · {formatDate(d)}
                </span>
              )}
              {/* One meal says its own cost; several add up here. */}
              {!folded && meals.length > 1 && priced(cost) && (
                <span className="shrink-0 pr-2 font-normal">
                  <PlanFigure cost={cost} />
                </span>
              )}
            </h2>
            {!folded && (
              <div className="flex flex-col gap-3 pt-1.5 pb-3">
                {slots.map((meal) => {
                  const entries = byCell.get(cellKey(iso, meal)) ?? [];
                  const ref = { date: iso, meal };
                  // An empty slot's own button names it: "Add lunch".
                  const named = entries.length > 0 || (meal === "dinner" && open.has(iso));
                  return (
                    <div key={meal}>
                      {slots.length > 1 && named && (
                        <h3 className={cn(KEY, "mb-1")}>{MEAL_LABELS[meal]}</h3>
                      )}
                      <PlanCell
                        {...ref}
                        // Out to the left, so a target stands clear of the words in it.
                        className="-ml-2 min-h-11 pl-2"
                        marked={Boolean(forOpenNights) && meal === "dinner" && open.has(iso)}
                        target={cellTarget(placing, ref, onPlace)}
                        drop={cellDrop(dragging, ref, onDrop)}
                      >
                        {!loaded && <div className="h-14 rounded-md bg-muted" />}
                        {entries.map((e) => (
                          <MealRow
                            key={e.key}
                            meal={e}
                            dimmed={dimmed.has(e.key)}
                            past={past}
                            cost={costs.entries.get(e.key)}
                            onDrag={onOpen ? undefined : onDrag}
                            menu={
                              onOpen ? (
                                <MealMenuButton
                                  title={e.recipe.title}
                                  aria-haspopup="dialog"
                                  onClick={() => onOpen(e)}
                                />
                              ) : (
                                <MealMenu
                                  {...actions}
                                  meal={e}
                                  cost={costs.entries.get(e.key)}
                                  onStartPlacing={onStartPlacing}
                                />
                              )
                            }
                          />
                        ))}
                        {loaded && entries.length === 0 && empty(iso, meal)}
                      </PlanCell>
                    </div>
                  );
                })}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
