import { Button, EmptyState, cn } from "@rudehn/ui";
import { ArrowLeft, ArrowRight, CircleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { primeAlarm, ringAlarm } from "../alarm";
import { api, type Recipe } from "../api";
import { Checklist } from "../components/cook/Checklist";
import { readyLine } from "../components/cook/readyLine";
import { CookHeader } from "../components/cook/CookHeader";
import { StepView } from "../components/cook/StepView";
import { TimerTray } from "../components/cook/TimerTray";
import {
  clearProgress,
  freshProgress,
  hasProgress,
  loadProgress,
  saveProgress,
  type CookProgress,
  type CookTimer,
} from "../cookProgress";
import { type Duration } from "../durations";
import { COOK_COLUMNS, PHONE, below } from "../layout";
import { recipeSteps } from "../steps";
import { useLoad } from "../useLoad";
import { useMediaQuery } from "../useMediaQuery";
import { useWakeLock } from "../useWakeLock";

/** How often a running countdown is redrawn. Under a second, so it never skips one. */
const TICK_MS = 250;
/** A finished timer rings this often... */
const RING_EVERY_MS = 2500;
/** ...for this long, then stays on screen quietly until it is dismissed. */
const RING_FOR_MS = 60_000;

const LEAVE_WITH_TIMERS =
  "Leave cook mode? Your timers keep counting, but they only ring while cook mode is open.";

/**
 * The current time, redrawn while anything is counting down. `refresh` brings
 * it up to date at once, for the tap that starts a timer: without it the new
 * countdown would show a few seconds more than it was started with until the
 * next tick.
 */
function useNow(ticking: boolean): [number, () => void] {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!ticking) return;
    const handle = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(handle);
  }, [ticking]);
  return [now, useCallback(() => setNow(Date.now()), [])];
}

/** A timer for a time written in a step, starting now. */
function timerFrom(step: number, duration: Duration): CookTimer {
  const now = Date.now();
  return {
    id: `${now}-${step}-${duration.start}`,
    step,
    at: duration.start,
    text: duration.text,
    endsAt: now + duration.seconds * 1000,
  };
}

/**
 * Cook mode: one step at a time, large, with the screen held on.
 *
 * Its own screen rather than a view of the recipe page. It sits outside the app
 * shell, so no navigation competes with Back and Next for the bottom of a
 * phone, and it has its own URL, so a reload - or iOS relaunching a discarded
 * app - lands back in it. Where the cook was is kept in cookProgress.
 *
 * Keyed by recipe so moving from one recipe's cook mode to another's starts
 * from that recipe's own progress rather than carrying the last one's over.
 */
export default function CookPage() {
  const { id } = useParams();
  return <Cooking key={id} recipeId={Number(id)} />;
}

function Cooking({ recipeId }: { recipeId: number }) {
  const { data: recipe, error, reload } = useLoad(
    useCallback(() => api.getRecipe(recipeId), [recipeId]),
  );

  if (error && !recipe) {
    return (
      <div
        className="flex min-h-dvh items-center justify-center bg-background p-6 font-sans tracking-normal"
        data-density="comfortable"
      >
        <EmptyState
          icon={<CircleAlert aria-hidden="true" />}
          title={error}
          actions={
            <>
              <Button variant="primary" onClick={reload}>
                Try again
              </Button>
              <Button variant="outline" render={<Link to={`/recipes/${recipeId}`} />}>
                Back to the recipe
              </Button>
            </>
          }
          role="alert"
        />
      </div>
    );
  }
  if (!recipe) return null;
  return <Kitchen recipe={recipe} />;
}

function Kitchen({ recipe }: { recipe: Recipe }) {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const wake = useWakeLock();
  const phone = useMediaQuery(below(PHONE));
  const narrow = useMediaQuery(below(COOK_COLUMNS));

  const [progress, setProgress] = useState<CookProgress>(() => loadProgress(recipe.id));
  const [resumed, setResumed] = useState(() => hasProgress(progress));
  const [view, setView] = useState<"steps" | "ingredients">("steps");
  const [now, refreshNow] = useNow(progress.timers.length > 0);
  const main = useRef<HTMLDivElement | null>(null);
  const stepsScroller = useRef<HTMLElement | null>(null);
  /** Back to the top of the step, whichever of the two scrolls holds it. */
  const toTop = useCallback(() => {
    main.current?.scrollTo?.({ top: 0 });
    stepsScroller.current?.scrollTo?.({ top: 0 });
  }, []);

  useEffect(() => saveProgress(recipe.id, progress), [recipe.id, progress]);

  const steps = recipeSteps(recipe.instructions);
  const last = Math.max(0, steps.length - 1);
  // A recipe edited to fewer steps since the progress was saved.
  const step = Math.min(progress.step, last);

  // The same scaling the recipe page's stepper applied, carried in the link.
  const wanted = Number(params.get("servings"));
  const servings = recipe.servings && Number.isInteger(wanted) && wanted > 0 ? wanted : null;
  const factor = servings && recipe.servings ? servings / recipe.servings : 1;

  const timers = [...progress.timers].sort((a, b) => a.endsAt - b.endsAt);
  const ringing = timers.some((t) => now >= t.endsAt && now - t.endsAt < RING_FOR_MS);

  useEffect(() => {
    if (!ringing) return;
    ringAlarm();
    const handle = setInterval(ringAlarm, RING_EVERY_MS);
    return () => clearInterval(handle);
  }, [ringing]);

  const goTo = useCallback(
    (to: number) => {
      setResumed(false);
      setView("steps");
      setProgress((p) => ({ ...p, step: Math.max(0, Math.min(to, last)) }));
      toTop();
    },
    [last, toTop],
  );

  // Arrow keys for a laptop on the counter. Not while typing, and a ticked
  // checkbox keeps focus, so it is not counted as typing.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input:not([type="checkbox"]), textarea, select, [contenteditable]')) {
        return;
      }
      if (event.key === "ArrowRight" && step < last) goTo(step + 1);
      else if (event.key === "ArrowLeft" && step > 0) goTo(step - 1);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [goTo, step, last]);

  function toggleIngredient(id: number) {
    setProgress((p) => ({
      ...p,
      checked: p.checked.includes(id) ? p.checked.filter((c) => c !== id) : [...p.checked, id],
    }));
  }

  function startTimer(duration: Duration) {
    primeAlarm();
    refreshNow();
    const timer = timerFrom(step, duration);
    setProgress((p) => ({ ...p, timers: [...p.timers, timer] }));
  }

  function addMinute(timer: CookTimer) {
    primeAlarm();
    refreshNow();
    setProgress((p) => ({
      ...p,
      timers: p.timers.map((t) =>
        t.id === timer.id ? { ...t, endsAt: Math.max(t.endsAt, Date.now()) + 60_000 } : t,
      ),
    }));
  }

  /** A timer for a step that gives no time, set by hand. */
  function setTimer(minutes: number) {
    primeAlarm();
    refreshNow();
    const now = Date.now();
    const timer: CookTimer = {
      id: `${now}-${step}-hand`,
      step,
      // Before the step's first word, so it is never taken for a time in it.
      at: -1,
      text: `${minutes} min`,
      endsAt: now + minutes * 60_000,
    };
    setProgress((p) => ({ ...p, timers: [...p.timers, timer] }));
  }

  function removeTimer(timer: CookTimer) {
    setProgress((p) => ({ ...p, timers: p.timers.filter((t) => t.id !== timer.id) }));
  }

  function startOver() {
    setResumed(false);
    setProgress(freshProgress());
    toTop();
  }

  function confirmLeave(event: MouseEvent) {
    if (progress.timers.length > 0 && !window.confirm(LEAVE_WITH_TIMERS)) event.preventDefault();
  }

  function finish() {
    if (progress.timers.length > 0 && !window.confirm(LEAVE_WITH_TIMERS)) return;
    clearProgress(recipe.id);
    navigate(`/recipes/${recipe.id}`);
  }

  const checkedCount = recipe.ingredients.filter((i) => progress.checked.includes(i.id!)).length;
  const total = recipe.ingredients.length;
  const showIngredients = !narrow || view === "ingredients";
  const showSteps = !narrow || view === "steps";
  const shownServings = servings ?? recipe.servings;

  const tab = (selected: boolean) =>
    cn(
      "flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-md border-0 px-1 font-sans text-base font-semibold",
      "outline-ring focus-visible:outline-2",
      selected ? "bg-card text-foreground shadow-sm" : "bg-transparent text-muted-foreground",
    );

  return (
    <div
      className="flex h-dvh flex-col bg-background font-sans tracking-normal text-foreground"
      data-density="comfortable"
    >
      <CookHeader
        title={recipe.title}
        recipeId={recipe.id}
        wake={wake}
        compact={phone}
        onExit={confirmLeave}
      />

      {narrow && (
        <div className="mx-3 mt-3 grid grid-cols-2 min-[721px]:mx-6 gap-1 rounded-lg bg-muted p-1" role="tablist" aria-label="Show">
          <button
            type="button"
            role="tab"
            id="cook-tab-steps"
            aria-selected={view === "steps"}
            aria-controls="cook-steps"
            className={tab(view === "steps")}
            onClick={() => setView("steps")}
          >
            Steps
          </button>
          <button
            type="button"
            role="tab"
            id="cook-tab-ingredients"
            aria-selected={view === "ingredients"}
            aria-controls="cook-ingredients"
            className={tab(view === "ingredients")}
            onClick={() => setView("ingredients")}
          >
            Ingredients
            {total > 0 && (
              <span className="text-[0.8125rem] font-normal whitespace-nowrap text-muted-foreground">
                {checkedCount} of {total} ready
              </span>
            )}
          </button>
        </div>
      )}

      <div
        ref={main}
        className={cn(
          "min-h-0 flex-1",
          // Side by side, each column scrolls on its own: ticking the last
          // ingredient must not carry the step out of sight.
          !narrow &&
            "grid grid-cols-[minmax(17rem,min(30rem,40%))_minmax(0,1fr)] grid-rows-[minmax(0,1fr)] gap-x-10 px-10 max-lg:gap-x-6 max-lg:px-6",
          narrow && "overflow-y-auto px-4 py-4 min-[721px]:px-6",
        )}
      >
        {showIngredients && (
          <section
            id="cook-ingredients"
            aria-labelledby={narrow ? "cook-tab-ingredients" : "cook-ingredients-title"}
            role={narrow ? "tabpanel" : undefined}
            className={cn(
              !narrow &&
                "my-6 max-h-[calc(100%-3rem)] self-start overflow-y-auto rounded-xl border border-solid border-border bg-card px-6 pt-5 pb-3",
            )}
          >
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 pb-2">
              <h2
                id="cook-ingredients-title"
                className={cn(
                  "m-0 font-sans text-xl font-semibold tracking-normal",
                  narrow && "sr-only",
                )}
              >
                Ingredients
              </h2>
              {/* The tab already says how many are ready. */}
              {(narrow ? shownServings : total > 0 || shownServings) && (
                <p className="m-0 text-sm text-muted-foreground">
                  {total > 0 && !narrow
                    ? readyLine(checkedCount, total, shownServings)
                    : `Serves ${shownServings}`}
                </p>
              )}
            </div>
            <Checklist
              ingredients={recipe.ingredients}
              checked={progress.checked}
              factor={factor}
              onToggle={toggleIngredient}
            />
          </section>
        )}

        {showSteps && (
          <section
            id="cook-steps"
            ref={stepsScroller}
            aria-labelledby={narrow ? "cook-tab-steps" : "cook-step-title"}
            role={narrow ? "tabpanel" : undefined}
            // Room inside the scroller for the focus rings at its edges.
            className={cn(!narrow && "-mx-1 h-full overflow-y-auto px-1 py-6")}
          >
            {steps.length === 0 ? (
              <p className="m-0 text-xl text-muted-foreground">
                This recipe has no steps yet.{" "}
                <Link className="font-medium text-primary-text" to={`/recipes/${recipe.id}/edit`}>
                  Add them
                </Link>
              </p>
            ) : (
              <StepView
                steps={steps}
                step={step}
                ingredients={recipe.ingredients}
                factor={factor}
                timers={progress.timers}
                now={now}
                resumed={resumed}
                onGoTo={goTo}
                onStartOver={startOver}
                onStartTimer={startTimer}
                onSetTimer={setTimer}
              />
            )}
          </section>
        )}
      </div>

      {timers.length > 0 && (
        <TimerTray
          timers={timers}
          now={now}
          onGoTo={goTo}
          onAddMinute={addMinute}
          onRemove={removeTimer}
        />
      )}

      <footer className="flex justify-between gap-3 border-0 border-t border-solid border-border bg-card px-10 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] max-lg:px-6 phone:px-4">
        <Button
          variant="outline"
          className={cn("h-14 px-6 text-base", phone && "flex-1")}
          onClick={() => goTo(step - 1)}
          disabled={step === 0 || steps.length === 0}
        >
          <ArrowLeft aria-hidden="true" />
          Back
        </Button>
        {step < last ? (
          <Button
            variant="primary"
            className={cn("h-14 px-8 text-base", phone && "flex-[2]")}
            onClick={() => goTo(step + 1)}
          >
            Next step
            <ArrowRight aria-hidden="true" />
          </Button>
        ) : (
          <Button
            variant="primary"
            className={cn("h-14 px-8 text-base", phone && "flex-[2]")}
            onClick={finish}
          >
            Finish
          </Button>
        )}
      </footer>
    </div>
  );
}
