import { Button, Input, Stepper, TextLink, cn } from "@rudehn/ui";
import { ChevronRight, Repeat } from "lucide-react";
import {
  forwardRef,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useNavigate } from "react-router-dom";

import type { EntryCost, Label, Meal, PlannedMeal, Scope } from "../../api";
import { formatWeekday, fromISODate } from "../../dates";
import { CellChooser } from "./CellChooser";
import { PlanFigure } from "./PlanFigure";
import { allowsFrom, asksScope, type MealChange } from "./mealEdits";
import { priced, repeatName } from "./plan";
import type { CellRef } from "./placing";
import { RepeatMenu } from "./RepeatMenu";
import { ScopePrompt } from "./ScopePrompt";
import { CHOICE, DETAIL, KEY } from "./styles";
import { useLabelChoice, type LabelChoice } from "./useLabelChoice";
import { usePendingEdit } from "./usePendingEdit";
import { asStored } from "./usePlannedServings";

/**
 * What is shown: the meal, the days it repeats on, or where it is moved or
 * copied to. A repeated meal's question (which days lose it, or get what was
 * changed here) shows over whichever it is, while it is asked.
 */
type View = "meal" | "repeat" | "move" | "copy";

/** What is shown, with the question that asked as what opened it. */
type Screen = View | "remove" | "save";

/** What the controls do, whichever frame holds them. */
export interface MealActions {
  labels: Label[];
  onCreateLabel: (name: string) => Promise<Label>;
  /** Steps a one-off meal's servings, saved as they are tapped. */
  onStepServings: (meal: PlannedMeal, delta: number) => void;
  /** Saves a change to the meal's servings or labels; answers whether it went through. */
  onChange: (meal: PlannedMeal, change: MealChange, scope?: Scope) => Promise<boolean>;
  onRemove: (meal: PlannedMeal, scope?: Scope) => void;
  onRepeat: (meal: PlannedMeal, weekdays: number[] | null) => void;
  /** Adds another recipe to the meal's own day and slot. */
  onAddAnother: (cell: CellRef) => void;
}

/** What the frame asks of the controls in it. */
export interface MealControlsHandle {
  /**
   * The frame is being dismissed: closes, unless a repeated meal's changes
   * have a question to ask first. Dismissed again, the question is dropped.
   */
  dismiss: () => void;
}

/**
 * A planned meal's own controls: its recipe, servings, labels, repeat, Move
 * to…, Copy to… and Remove. In a popover beside the meal, or on a phone in a
 * sheet from the bottom of the screen.
 *
 * Closing is what saves the labels, so ticking two is one write. A repeated
 * meal's servings wait with them: every change to it asks Just this day or
 * From this day on, once, and it is asked on closing and sent as one write. A
 * one-off's servings save as they are tapped, having nothing to ask.
 */
export const MealControls = forwardRef<
  MealControlsHandle,
  MealActions & {
    /** The meal as shown, with a one-off's stepped count in it. */
    meal: PlannedMeal;
    cost: EntryCost | undefined;
    /** Moves the meal to a cell, or copies it there, chosen from `days`. */
    onPlace?: (meal: PlannedMeal, cell: CellRef, copy: boolean) => void;
    /** The week's seven days, Monday first, to choose from. */
    days?: Date[];
    /** Starts placing the meal on the week itself, where its cells can be pressed. */
    onStartPlacing?: (meal: PlannedMeal, copy: boolean) => void;
    /**
     * Says when closing has something to finish first, and when it no longer
     * has: a frame the page can be pressed through holds the page back then,
     * or the press would take the controls away with what they hold.
     */
    onHold?: (holding: boolean) => void;
    onClose: () => void;
  }
>(function MealControls(
  {
    meal,
    cost,
    labels,
    onCreateLabel,
    onStepServings,
    onChange,
    onRemove,
    onRepeat,
    onAddAnother,
    onPlace,
    days = [],
    onStartPlacing,
    onHold,
    onClose,
  },
  ref,
) {
  const [view, setView] = useState<View>("meal");
  const root = useRef<HTMLDivElement>(null);
  const forId = useId();
  const pastId = useId();
  const waitingId = useId();
  const repeated = asksScope(meal);
  // Its days change from this day on, which a passed day cannot take.
  const past = !allowsFrom(meal);
  const weekday = formatWeekday(fromISODate(meal.plan_date));
  const title = meal.recipe.title;

  // A repeated meal's count as stepped here, until this closes; null until it
  // is stepped.
  const [count, setCount] = useState<number | null>(null);
  const choice = useLabelChoice({
    labels,
    chosen: meal.labels.map((l) => l.id),
    onCreate: onCreateLabel,
  });

  const servings = count ?? meal.servings ?? meal.recipe.servings;
  const stored = count === null ? meal.servings : asStored(meal, count);
  const servingsChanged = stored !== meal.servings;
  const changed = choice.changed || servingsChanged;
  const change: MealChange = {
    ...(servingsChanged && { servings: stored }),
    ...(choice.changed && { labelIds: choice.ids }),
  };

  // A repeated meal's question, while it is asked, and which one it is.
  const pending = usePendingEdit();
  const [asked, setAsked] = useState<"remove" | "save">("remove");
  const screen: Screen = pending.question ? asked : view;

  // A question takes focus as it is asked, and the control that asked it
  // gets it back when the meal shows again.
  const from = useRef<Screen>("meal");
  useEffect(() => {
    const find = (selector: string) => root.current?.querySelector<HTMLElement>(selector);
    if (screen === "remove" || screen === "save") find("[data-first]")?.focus();
    else if (screen === "move" || screen === "copy") find("[aria-pressed=true]")?.focus();
    else if (screen === "meal" && from.current !== "meal")
      find(`[data-opens="${from.current}"]`)?.focus();
    from.current = screen;
  }, [screen]);

  const navigate = useNavigate();
  // Closing, or going on to the recipe, once the label being made is in.
  const [leaving, setLeaving] = useState<{ to?: string } | null>(null);

  /**
   * However it is closed, and whether to go on to another page. A label still
   * being made is waited for. A repeated meal with changes asks which days get
   * them; closing while that is asked is its Cancel, which drops them. A
   * one-off's go at once.
   */
  function leave(to?: string) {
    if (screen === "save") return onClose();
    if (choice.creating) return setLeaving({ to });
    if (!changed) {
      onClose();
      if (to) navigate(to);
      return;
    }
    setAsked("save");
    pending.propose({
      meal,
      ask: "Which days get these changes?",
      commit: async (scope) => {
        onClose();
        // Not until it is saved, as only this page says when it was not.
        if ((await onChange(meal, change, scope)) && to) navigate(to);
      },
      cancel: onClose,
    });
  }
  const dismiss = () => leave();

  const { creating, error: refused } = choice;
  useEffect(() => {
    if (!leaving || creating) return;
    setLeaving(null);
    // A label that was refused keeps this open, to say why.
    if (!refused) leave(leaving.to);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- leave is as of this render
  }, [leaving, creating, refused]);

  useImperativeHandle(ref, () => ({ dismiss }));

  function step(delta: number) {
    if (!repeated) return onStepServings(meal, delta);
    if (servings != null) setCount(Math.max(1, servings + delta));
  }

  /** Cancelling a repeated meal's question goes back to the meal. */
  function remove() {
    setAsked("remove");
    pending.propose({
      meal,
      ask: `Remove ${title} from which days?`,
      commit: (scope) => {
        onClose();
        onRemove(meal, scope);
      },
    });
  }

  /**
   * Saves a one-off's waiting labels before something else is done to it, so
   * the repeat it becomes, or the copy made of it, has them. A repeated meal
   * has none waiting by then (see `waiting`). Answers whether to go on.
   */
  const settled = async () => !changed || repeated || (await onChange(meal, change));

  /** The meal as it now is, its waiting labels on it. */
  const current = (): PlannedMeal => ({
    ...meal,
    servings: stored,
    labels: choice.all.filter((l) => choice.ticked.has(l.id)),
  });

  async function repeat(weekdays: number[] | null) {
    onClose();
    if (await settled()) onRepeat(meal, weekdays);
  }

  async function place(cell: CellRef, copy: boolean) {
    onClose();
    if (await settled()) onPlace?.(current(), cell, copy);
  }

  async function startPlacing(copy: boolean) {
    const placed = current();
    onClose();
    if (await settled()) onStartPlacing?.(placed, copy);
  }

  function addAnother() {
    dismiss();
    onAddAnother({ date: meal.plan_date, meal: meal.meal });
  }

  // A repeated meal's changes wait on their question until this closes.
  // Changing its days, or moving or copying it, is a write of its own, and
  // one made beside them would leave them unasked, or answer for them.
  const waiting = repeated && changed;
  // A label being made is waited for too, but only for a moment.
  const blocked = waiting || creating;
  // Its days change from this day on, which a passed day cannot take either.
  const repeatBlocked = past || blocked;

  // Before it is drawn, so no press comes between the change and the hold.
  useLayoutEffect(() => {
    onHold?.(blocked);
    return () => onHold?.(false);
  }, [blocked, onHold]);

  const row = "flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-0 border-t border-solid border-border py-2";
  const key = cn(KEY, "w-18 shrink-0");

  return (
    <div ref={root} className="flex flex-col">
      {pending.question && <ScopePrompt question={pending.question} />}

      {screen === "meal" && (
        <>
          <TextLink
            className="mb-3 font-semibold break-words"
            render={
              <Link
                to={`/recipes/${meal.recipe.id}`}
                onClick={(event) => {
                  // Opened in a tab of its own, it leaves this one as it is.
                  const { metaKey, ctrlKey, shiftKey, altKey } = event;
                  if (metaKey || ctrlKey || shiftKey || altKey || !(changed || creating)) return;
                  event.preventDefault();
                  leave(`/recipes/${meal.recipe.id}`);
                }}
              />
            }
          >
            {title}
          </TextLink>

          {(servings != null || priced(cost)) && (
            <div className={row}>
              <span className={key} aria-hidden="true">
                {servings != null ? "Servings" : "Cost"}
              </span>
              {servings != null && (
                <Stepper
                  label="Servings"
                  value={servings}
                  min={1}
                  decrementLabel="Fewer servings"
                  incrementLabel="More servings"
                  onValueChange={(next) => {
                    if (next !== null && next !== servings) step(next - servings);
                  }}
                />
              )}
              {priced(cost) && (
                <span className="ml-auto text-sm text-muted-foreground">
                  <PlanFigure cost={cost} />
                </span>
              )}
              {stored != null && meal.recipe.servings != null && (
                <p className={cn(DETAIL, "basis-full pl-21")}>
                  The recipe serves {meal.recipe.servings}
                </p>
              )}
            </div>
          )}

          <div className={cn(row, "flex-nowrap items-start")}>
            <span className={cn(key, "leading-9 pointer-coarse:leading-11")} id={forId}>
              For
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap gap-2" role="group" aria-labelledby={forId}>
              {choice.all.map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className={cn(CHOICE, "max-w-full")}
                  aria-pressed={choice.ticked.has(l.id)}
                  onClick={() => choice.toggle(l.id)}
                >
                  <span className="truncate">{l.name}</span>
                </button>
              ))}
              <NewLabel choice={choice} />
            </div>
          </div>

          <button
            type="button"
            className={cn(
              row,
              "w-full flex-nowrap text-left outline-ring focus-visible:outline-2",
              repeatBlocked ? "cursor-default" : "cursor-pointer hover:bg-accent",
            )}
            data-opens="repeat"
            aria-disabled={repeatBlocked}
            aria-describedby={past ? pastId : waiting ? waitingId : undefined}
            onClick={() => !repeatBlocked && setView("repeat")}
          >
            <span className={key}>Repeat</span>
            <span
              className={cn(
                "flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium",
                repeatBlocked ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {meal.repeat && <Repeat aria-hidden="true" className="size-3.5 shrink-0" />}
              {repeatName(meal.plan_date, meal.repeat?.weekdays ?? null)}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </button>
          {past && (
            <p className={cn(DETAIL, "pb-2 pl-21")} id={pastId}>
              That day has passed
            </p>
          )}

          <div className={row}>
            {(["move", "copy"] as const).map((verb) => (
              <Button
                variant="outline"
                key={verb}
                className="flex-1"
                data-opens={verb}
                aria-disabled={blocked}
                aria-describedby={waiting ? waitingId : undefined}
                onClick={() => {
                  if (blocked) return;
                  if (onStartPlacing) void startPlacing(verb === "copy");
                  else setView(verb);
                }}
              >
                {verb === "move" ? "Move to…" : "Copy to…"}
              </Button>
            ))}
          </div>
          {waiting && (
            <p className={cn(DETAIL, "pb-2")} id={waitingId}>
              Close to save the changes above, then change its days, move or copy it.
            </p>
          )}

          <div className={row}>
            {/* A repeated meal's changes are asked about first, and adding on
                top of the question would hide it. */}
            <Button
              variant="outline"
              className="flex-1"
              aria-disabled={blocked}
              aria-describedby={waiting ? waitingId : undefined}
              onClick={() => !blocked && addAnother()}
            >
              Add another {meal.meal}
            </Button>
            <Button
              variant="ghost"
              className="flex-1 [--button-ink:var(--destructive-text)]"
              onClick={remove}
              data-opens="remove"
            >
              Remove from {weekday}
            </Button>
          </div>
        </>
      )}

      {screen === "repeat" && (
        <>
          <RepeatMenu
            day={meal.plan_date}
            current={meal.repeat?.weekdays ?? null}
            past={past}
            onChoose={(weekdays) => void repeat(weekdays)}
          />
          <Button variant="ghost" className="mt-3" onClick={() => setView("meal")}>
            Back
          </Button>
        </>
      )}

      {(screen === "move" || screen === "copy") && (
        <PlaceMeal
          meal={meal}
          days={days}
          copy={view === "copy"}
          onPlace={(cell) => void place(cell, view === "copy")}
          onBack={() => setView("meal")}
        />
      )}
    </div>
  );
});

/**
 * Where a meal is moved or copied to. It starts at the meal's own day and
 * meal, which is no place to put it, as a drag back onto its own cell is not:
 * one tap away from wherever it goes.
 */
function PlaceMeal({
  meal,
  days,
  copy,
  onPlace,
  onBack,
}: {
  meal: PlannedMeal;
  days: Date[];
  copy: boolean;
  onPlace: (cell: CellRef) => void;
  onBack: () => void;
}) {
  const [date, setDate] = useState(meal.plan_date);
  const [slot, setSlot] = useState<Meal>(meal.meal);
  const own = date === meal.plan_date && slot === meal.meal;
  return (
    <div className="flex flex-col gap-3">
      <CellChooser days={days} date={date} meal={slot} onDate={setDate} onMeal={setSlot} />
      <Button variant="primary" disabled={own} onClick={() => onPlace({ date, meal: slot })}>
        {copy ? "Copy" : "Move"}
      </Button>
      <Button variant="ghost" onClick={onBack}>
        Back
      </Button>
    </div>
  );
}

/**
 * The "+ New" chip, which turns into a field for a label's name. Enter makes
 * the label; Escape puts the chip back without closing what is around it.
 * Leaving the field does not: what is below it would move up from under the
 * press that left it.
 */
function NewLabel({ choice }: { choice: LabelChoice }) {
  const [naming, setNaming] = useState(false);
  const { draft, error } = choice;
  const chip = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  // The chip takes focus back once it is in place again.
  const refocus = useRef(false);

  useEffect(() => {
    if (naming || !refocus.current) return;
    refocus.current = false;
    chip.current?.focus();
  }, [naming]);

  function stop() {
    refocus.current = true;
    setNaming(false);
    choice.stopNaming();
  }

  async function create() {
    await choice.create();
    field.current?.focus();
  }

  if (!naming) {
    return (
      <button
        ref={chip}
        type="button"
        className={cn(CHOICE, "border-dashed text-muted-foreground")}
        onClick={() => setNaming(true)}
      >
        + New
      </button>
    );
  }
  return (
    <span className="flex w-40 flex-col gap-1">
      <label className="sr-only" htmlFor={fieldId}>
        New label
      </label>
      <Input
        id={fieldId}
        ref={field}
        autoFocus
        placeholder="New label…"
        maxLength={40}
        enterKeyHint="done"
        value={draft}
        onChange={(e) => choice.setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void create();
          } else if (e.key === "Escape") {
            // Spent here, so what is around it does not close on it too: that
            // closes on an Escape that reaches the document.
            e.preventDefault();
            e.stopPropagation();
            stop();
          }
        }}
      />
      {error && (
        <span className="text-xs text-destructive-text" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
