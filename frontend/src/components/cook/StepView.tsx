import { cn } from "@rudehn/ui";
import { Timer } from "lucide-react";

import type { Ingredient } from "../../api";
import type { CookTimer } from "../../cookProgress";
import { formatClock, splitStep, type Duration } from "../../durations";
import { inThisStep } from "../../inThisStep";
import { formatQuantity } from "../../quantity";
import { TimerChooser } from "./TimerChooser";

/** A line's name as a chip says it: without what is in brackets or after a comma. */
const shortName = (name: string) =>
  name.replace(/\s*\([^)]*\)/g, "").split(",")[0].trim() || name;

/**
 * One step: where it is in the recipe, the step's own words with a button on
 * each time in them, the ingredients it names, and a timer by hand where it
 * gives no time.
 */
export function StepView({
  steps,
  step,
  ingredients,
  factor,
  timers,
  now,
  resumed,
  onGoTo,
  onStartOver,
  onStartTimer,
  onSetTimer,
}: {
  steps: string[];
  step: number;
  ingredients: Ingredient[];
  factor: number;
  timers: CookTimer[];
  now: number;
  /** Whether this is progress picked up from before, which says so once. */
  resumed: boolean;
  onGoTo: (step: number) => void;
  onStartOver: () => void;
  onStartTimer: (duration: Duration) => void;
  onSetTimer: (minutes: number) => void;
}) {
  const text = steps[step];
  const parts = splitStep(text);
  const timed = parts.some((part) => typeof part !== "string");
  const named = inThisStep(text, ingredients);
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2
          className="m-0 font-sans text-base font-semibold tracking-normal text-primary-text"
          id="cook-step-title"
        >
          Step {step + 1} <span className="font-normal text-muted-foreground">of {steps.length}</span>
        </h2>
        {resumed && (
          <p className="m-0 text-sm text-muted-foreground pointer-coarse:text-base">
            Picked up where you left off ·{" "}
            <button
              type="button"
              className="cursor-pointer rounded-sm border-0 bg-transparent p-0 font-sans text-[length:inherit] font-medium text-primary-text underline outline-ring focus-visible:outline-2 pointer-coarse:min-h-11"
              onClick={onStartOver}
            >
              Start over
            </button>
          </p>
        )}
      </div>

      <ol className="m-0 mt-2 mb-6 flex list-none gap-1 p-0">
        {steps.map((_, i) => (
          <li key={i} className="flex-1">
            <button
              type="button"
              aria-label={`Go to step ${i + 1}`}
              aria-current={i === step ? "step" : undefined}
              onClick={() => onGoTo(i)}
              className="group block w-full cursor-pointer border-0 bg-transparent py-2 outline-ring focus-visible:outline-2"
            >
              <span
                className={cn(
                  "block h-1.5 rounded-full transition-colors",
                  i === step
                    ? "bg-primary"
                    : i < step
                      ? "bg-primary/45 group-hover:bg-primary/70"
                      : "bg-muted group-hover:bg-primary/25",
                )}
              />
            </button>
          </li>
        ))}
      </ol>

      <p
        className="m-0 text-[1.75rem] leading-normal break-words text-foreground phone:text-[1.375rem]"
        aria-live="polite"
      >
        {parts.map((part, i) => {
          if (typeof part === "string") return part;
          const timer = timers.find((t) => t.step === step && t.at === part.start);
          const chip =
            "inline-flex items-baseline gap-1.5 rounded-md px-1.5 font-medium [&>svg]:size-[0.8em] [&>svg]:self-center";
          if (!timer) {
            return (
              <button
                key={i}
                type="button"
                className={cn(
                  chip,
                  "cursor-pointer border-0 bg-accent font-sans text-[length:inherit] leading-[inherit] text-accent-foreground",
                  "hover:bg-primary/20 outline-ring focus-visible:outline-2",
                )}
                aria-label={`Start a ${part.text} timer`}
                onClick={() => onStartTimer(part)}
              >
                <Timer aria-hidden="true" />
                {part.text}
              </button>
            );
          }
          const done = now >= timer.endsAt;
          return (
            <span key={i} className={cn(chip, "bg-success-subtle text-success-text")}>
              <Timer aria-hidden="true" />
              {part.text}
              <span className="text-[0.8em] font-semibold tabular-nums">
                {done ? "done" : formatClock((timer.endsAt - now) / 1000)}
              </span>
            </span>
          );
        })}
      </p>

      {named.length > 0 && (
        <section aria-labelledby="cook-in-step" className="mt-6">
          <h3
            id="cook-in-step"
            className="m-0 mb-2 font-sans text-sm font-normal tracking-normal text-muted-foreground"
          >
            In this step
          </h3>
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {named.map((ing, i) => {
              const amount = formatQuantity(
                ing.quantity != null ? ing.quantity * factor : null,
                ing.unit,
              );
              return (
                <li key={ing.id ?? i} className="rounded-md bg-muted px-2.5 py-1.5 text-base">
                  {amount && <span className="mr-1.5 font-semibold">{amount}</span>}
                  {shortName(ing.name)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {!timed && (
        <div className="mt-8">
          <TimerChooser onStart={onSetTimer} />
        </div>
      )}
    </div>
  );
}
