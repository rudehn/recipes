import { cn } from "@rudehn/ui";
import { useId } from "react";

import type { Meal } from "../../api";
import { formatDate, formatWeekday, toISODate } from "../../dates";
import { capitalized } from "../../text";
import { MEALS } from "./plan";
import { CHOICE, KEY } from "./styles";

/**
 * A cell of the week chosen on a phone: a day of the week and a meal, as
 * chips, one of each pressed. Two taps where the desktop aims at a cell, and
 * no cells to aim at on a list a week long.
 */
export function CellChooser({
  days,
  date,
  meal,
  onDate,
  onMeal,
}: {
  /** The week's seven days, Monday first. */
  days: Date[];
  /** The chosen day (ISO), or null while none is. */
  date: string | null;
  meal: Meal;
  onDate: (date: string) => void;
  onMeal: (meal: Meal) => void;
}) {
  const dayId = useId();
  const mealId = useId();
  return (
    <>
      <h4 className={KEY} id={dayId}>
        Day
      </h4>
      <div className="grid grid-cols-7 gap-1" role="group" aria-labelledby={dayId}>
        {days.map((d) => {
          const iso = toISODate(d);
          const weekday = formatWeekday(d);
          return (
            <button
              key={iso}
              type="button"
              className={cn(CHOICE, "min-h-14 flex-col gap-0.5 px-0")}
              aria-label={`${weekday}, ${formatDate(d)}`}
              aria-pressed={date === iso}
              onClick={() => onDate(iso)}
            >
              <span>{weekday[0]}</span>
              <span className="text-xs font-normal tabular-nums">{d.getDate()}</span>
            </button>
          );
        })}
      </div>

      <h4 className={KEY} id={mealId}>
        Meal
      </h4>
      <div className="grid grid-cols-2 gap-2" role="group" aria-labelledby={mealId}>
        {MEALS.map((m) => (
          <button
            key={m}
            type="button"
            className={CHOICE}
            aria-pressed={meal === m}
            onClick={() => onMeal(m)}
          >
            {capitalized(m)}
          </button>
        ))}
      </div>
    </>
  );
}
