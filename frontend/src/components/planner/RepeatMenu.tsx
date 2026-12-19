import { Button, cn } from "@rudehn/ui";
import { Check } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import {
  EVERY_DAY,
  WEEKDAY_NAMES,
  dayName,
  repeatName,
  repeatPatterns,
  sameWeekdays,
  shortWeekday,
  weekdayOf,
} from "./plan";
import { CHOICE, CHOICE_ROW, DETAIL } from "./styles";

/** The tick's column, kept by every choice so their names line up. */
function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className="inline-flex w-4 shrink-0 text-primary-text">
      {on && <Check className="size-4" />}
    </span>
  );
}

/**
 * The days a meal repeats on. `current` is the repeat's weekdays (0 is
 * Monday), or null for a one-off; the choice answers the same, null being
 * Just this day.
 *
 * Every choice here takes effect from the meal's own day on, so nothing asks
 * Just this day or From this day on: a repeated meal's choices say so
 * instead, and Just this day on one ends the repeat after its day. For the
 * same reason a day that has passed offers nothing. Days that leave out the
 * meal's own weekday leave its meal on its own day, as a one-off.
 */
export function RepeatMenu({
  day,
  current,
  past,
  onChoose,
}: {
  /** The meal's day, ISO. */
  day: string;
  current: number[] | null;
  past: boolean;
  onChoose: (weekdays: number[] | null) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const ids = useId();
  const own = weekdayOf(day);
  // The weekdays ticked in Custom…, or null while the patterns show.
  const [custom, setCustom] = useState<Set<number> | null>(null);
  const since = current === null ? "" : ` from ${dayName(day)} on`;

  const patterns = repeatPatterns(own);
  const isCustom = !patterns.some((p) => sameWeekdays(p.weekdays, current));
  const view = custom === null ? "patterns" : "custom";

  // Whichever view is showing starts with its first choice focused.
  useEffect(() => {
    root.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, [view]);

  if (custom !== null) {
    const chosen = [...custom].sort((a, b) => a - b);
    const toggle = (weekday: number) => {
      const next = new Set(custom);
      if (next.has(weekday)) next.delete(weekday);
      else next.add(weekday);
      setCustom(next);
    };
    return (
      <div className="flex flex-col gap-1" role="group" aria-label="Repeat on" ref={root}>
        <div className="grid grid-cols-7 gap-1">
          {EVERY_DAY.map((weekday) => (
            <button
              key={weekday}
              type="button"
              className={cn(CHOICE, "px-0 text-xs")}
              aria-label={WEEKDAY_NAMES[weekday]}
              aria-pressed={custom.has(weekday)}
              onClick={() => toggle(weekday)}
            >
              {shortWeekday(weekday)}
            </button>
          ))}
        </div>
        <p className={cn(DETAIL, "my-2")}>
          {chosen.length === 0
            ? "Choose at least one day"
            : // A custom set that is one of the patterns reads as that pattern.
              `${repeatName(day, chosen)}${since}`}
          {/* The meal the days are chosen from keeps its own day either
              way, as a one-off where the days leave it out. */}
          {chosen.length > 0 && !custom.has(own) && (
            <span className="block">This {WEEKDAY_NAMES[own]} stays as it is</span>
          )}
        </p>
        <Button
          variant="outline"
          size="sm"
          disabled={chosen.length === 0}
          onClick={() => onChoose(chosen)}
        >
          Save
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1" role="group" aria-label="Repeat" ref={root}>
      {past && <p className={DETAIL}>That day has passed</p>}
      {patterns.map((p) =>
        p.weekdays === null && current !== null ? (
          // On a repeated meal this one ends the repeat, which its name alone
          // does not say; the line under it does, as its description.
          <button
            key={p.name}
            type="button"
            className={CHOICE_ROW}
            aria-pressed={false}
            aria-labelledby={`${ids}-name`}
            aria-describedby={`${ids}-note`}
            disabled={past}
            onClick={() => onChoose(null)}
          >
            <Tick on={false} />
            <span className="flex flex-col">
              <span id={`${ids}-name`}>{p.name}</span>
              <span id={`${ids}-note`} className="text-xs text-muted-foreground">
                Stops repeating after {dayName(day)}
              </span>
            </span>
          </button>
        ) : (
          <button
            key={p.name}
            type="button"
            className={CHOICE_ROW}
            aria-pressed={sameWeekdays(p.weekdays, current)}
            disabled={past}
            onClick={() => onChoose(p.weekdays)}
          >
            <Tick on={sameWeekdays(p.weekdays, current)} />
            {p.weekdays === null ? p.name : `${p.name}${since}`}
          </button>
        ),
      )}
      <button
        type="button"
        className={CHOICE_ROW}
        aria-pressed={isCustom}
        disabled={past}
        onClick={() => setCustom(new Set(current ?? [own]))}
      >
        <Tick on={isCustom} />
        Custom…
      </button>
    </div>
  );
}
