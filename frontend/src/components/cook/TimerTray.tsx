import { Button, cn } from "@rudehn/ui";
import { Timer, X } from "lucide-react";

import type { CookTimer } from "../../cookProgress";
import { formatClock } from "../../durations";

/**
 * The running timers, soonest first: what each is for, what is left, another
 * minute, and a way to cancel it. One that has finished stands out until it
 * is dismissed.
 */
export function TimerTray({
  timers,
  now,
  onGoTo,
  onAddMinute,
  onRemove,
}: {
  timers: CookTimer[];
  now: number;
  onGoTo: (step: number) => void;
  onAddMinute: (timer: CookTimer) => void;
  onRemove: (timer: CookTimer) => void;
}) {
  return (
    <section aria-label="Timers" className="px-6 pb-3 phone:px-3">
      <ul className="m-0 flex list-none flex-wrap justify-end gap-2 p-0 phone:flex-col phone:flex-nowrap phone:items-stretch">
        {timers.map((timer) => {
          const done = now >= timer.endsAt;
          return (
            <li
              key={timer.id}
              className={cn(
                "flex items-center gap-3 rounded-lg border border-solid py-1.5 pr-1.5 pl-4 shadow-sm",
                done
                  ? "border-primary bg-primary text-primary-foreground motion-safe:animate-pulse"
                  : "border-primary bg-card text-foreground",
              )}
            >
              {/* A phone gives its room to the label instead. */}
              <Timer
                aria-hidden="true"
                className={cn("size-4 shrink-0 phone:hidden", !done && "text-primary-text")}
              />
              <button
                type="button"
                className={cn(
                  "min-w-0 cursor-pointer truncate rounded-sm border-0 bg-transparent p-0 text-left font-sans text-sm hover:underline",
                  "pointer-coarse:min-h-11 pointer-coarse:text-base",
                  // On a phone the step over what the timer is for, so neither is cut short.
                  "phone:flex phone:flex-col phone:justify-center phone:leading-tight",
                  "outline-ring focus-visible:outline-2",
                  done ? "text-primary-foreground" : "text-muted-foreground",
                )}
                aria-label={`Step ${timer.step + 1}, ${timer.text}. Go to step ${timer.step + 1}`}
                onClick={() => onGoTo(timer.step)}
              >
                <span className="truncate">Step {timer.step + 1}</span>
                <span className="phone:hidden"> · </span>
                <span className="truncate">{timer.text}</span>
              </button>
              {/* Remounted rather than updated when it finishes: an alert is
                  announced when it appears, and a countdown that was one all
                  along would be read out every second. */}
              {done ? (
                <span key="done" role="alert" className="ml-auto min-w-16 text-right text-2xl font-bold">
                  Done
                </span>
              ) : (
                <span key="left" className="ml-auto min-w-16 text-right text-2xl font-bold tabular-nums">
                  {formatClock((timer.endsAt - now) / 1000)}
                </span>
              )}
              <Button variant="secondary" onClick={() => onAddMinute(timer)}>
                +1 min
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className={cn(done && "[--button-ink:var(--primary-foreground)]")}
                aria-label={done ? `Dismiss the ${timer.text} timer` : `Cancel the ${timer.text} timer`}
                onClick={() => onRemove(timer)}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
