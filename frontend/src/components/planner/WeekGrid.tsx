import { cn } from "@rudehn/ui";
import { Plus } from "lucide-react";
import { Fragment } from "react";

import { formatDate, formatDay, toISODate } from "../../dates";
import { dayName } from "../../recipeDetail";
import { MealCard } from "./MealCard";
import { MealMenu } from "./MealMenu";
import { PlanCell } from "./PlanCell";
import { PlanFigure } from "./PlanFigure";
import { MEAL_LABELS, cellKey, priced, type LayoutProps } from "./plan";
import { cellDrop, cellTarget } from "./placing";
import { DETAIL, KEY } from "./styles";

/**
 * The week as a grid: a column per day, and a row per meal shown.
 *
 * Row-major, because that is the order a CSS grid fills itself in: the days'
 * heads, then each meal's name over its seven days. The name has a line of its
 * own rather than a column, so a day is as wide showing four meals as one.
 */
export function WeekGrid({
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
}: LayoutProps) {
  const forOpenNights = placing?.kind === "recipe" && placing.suggestion;
  return (
    <div
      data-layout="week"
      aria-busy={!loaded}
      className="grid grid-cols-7 gap-2"
    >
      {days.map((d) => {
        const iso = toISODate(d);
        const isToday = iso === today;
        const cost = costs.days.get(iso);
        return (
          <div
            key={iso}
            data-day={iso}
            aria-current={isToday ? "date" : undefined}
            className={cn(
              "rounded-md border border-solid px-2.5 py-1.5",
              isToday ? "border-primary bg-accent" : "border-transparent",
            )}
          >
            <h2 className="m-0 font-sans tracking-normal">
              <span
                className={cn(
                  "block text-xs font-semibold",
                  isToday ? "text-accent-foreground" : "text-muted-foreground",
                )}
              >
                {isToday ? "Today" : formatDay(d)}
              </span>
              <span className="block text-base font-semibold text-foreground">{formatDate(d)}</span>
            </h2>
            {/* A line kept whatever it holds, so the cards under it line up. */}
            <p className={cn(DETAIL, "min-h-4")}>
              {priced(cost) ? <PlanFigure cost={cost} /> : loaded && open.has(iso) && "Open"}
            </p>
          </div>
        );
      })}

      {/* A fragment, not a wrapper: the cells are the grid's own children. */}
      {slots.map((meal) => {
        // With two dinners on one night, the others' one card would be drawn
        // twice its height to match.
        const stretch = days.every(
          (d) => (byCell.get(cellKey(toISODate(d), meal)) ?? []).length < 2,
        );
        return (
          <Fragment key={meal}>
            {slots.length > 1 && (
              <h3 className={cn(KEY, "col-span-full mt-2")}>{MEAL_LABELS[meal]}</h3>
            )}
            {days.map((d) => {
              const iso = toISODate(d);
              const entries = byCell.get(cellKey(iso, meal)) ?? [];
              const ref = { date: iso, meal };
              return (
                <PlanCell
                  key={iso}
                  {...ref}
                  className={meal === "dinner" ? "min-h-48" : "min-h-16"}
                  marked={Boolean(forOpenNights) && meal === "dinner" && open.has(iso)}
                  target={cellTarget(placing, ref, onPlace)}
                  drop={cellDrop(dragging, ref, onDrop)}
                >
                  {!loaded && <div className="grow rounded-lg bg-muted" />}
                  {entries.map((e) => (
                    <MealCard
                      key={e.key}
                      meal={e}
                      dimmed={dimmed.has(e.key)}
                      past={iso < today}
                      stretch={stretch}
                      onDrag={onDrag}
                      menu={
                        <MealMenu
                          {...actions}
                          meal={e}
                          cost={costs.entries.get(e.key)}
                          onStartPlacing={onStartPlacing}
                        />
                      }
                    />
                  ))}
                  {loaded && entries.length === 0 && (
                    <button
                      type="button"
                      aria-label={`Add ${meal}, ${dayName(iso)}`}
                      onClick={() => onAdd(ref)}
                      className={cn(
                        "flex grow cursor-pointer flex-col items-center justify-center gap-2 rounded-lg p-2",
                        "border border-dashed border-input bg-card text-sm font-medium",
                        "hover:border-primary hover:bg-accent",
                        "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
                        iso < today ? "text-muted-foreground" : "text-foreground",
                      )}
                    >
                      <Plus aria-hidden="true" className="size-4 text-primary-text" />
                      {slots.length === 1 && `Add ${meal}`}
                    </button>
                  )}
                </PlanCell>
              );
            })}
          </Fragment>
        );
      })}
    </div>
  );
}
