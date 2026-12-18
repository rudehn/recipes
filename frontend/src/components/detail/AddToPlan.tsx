import { Alert, Button, Field, Popover, Select, ToggleGroup, cn } from "@rudehn/ui";
import { useRef, useState, type ReactElement } from "react";

import { api, type Meal, type Recipe } from "../../api";
import { chooserWeeks, dayName, defaultMeal } from "../../recipeDetail";
import { MEAL_LABELS } from "../planner/plan";

const MEALS: Meal[] = ["breakfast", "lunch", "dinner", "snack"];

/** Today through next week's Sunday, today and tomorrow said as such. */
function dayOptions(today: string): { value: string; label: string }[] {
  const days = chooserWeeks(today).flatMap((week) => week.days.filter((day) => !day.past));
  return days.map(({ date }, i) => {
    const prefix = i === 0 ? "Today, " : i === 1 ? "Tomorrow, " : "";
    return { value: date, label: `${prefix}${dayName(date)}` };
  });
}

/**
 * The Add to plan chooser: a day from today to next Sunday and a meal, then one
 * tap puts the recipe there as a one-off meal at its own servings. A failure
 * keeps the choice, so trying again is one tap too; one that comes back after
 * the chooser was closed is the page's to say.
 */
export function AddToPlan({
  recipe,
  today,
  trigger,
  onOpen,
  onAdded,
  onFailedClosed,
}: {
  recipe: Pick<Recipe, "id" | "meals">;
  today: string;
  trigger: ReactElement;
  /** Each opening, so the page can clear what the last add said. */
  onOpen: () => void;
  onAdded: (date: string, meal: Meal) => void;
  /** An add that failed once the chooser had closed, where its own message cannot be seen. */
  onFailedClosed: (date: string, meal: Meal) => void;
}) {
  const [open, setOpen] = useState(false);
  // Read when the add answers, which may be after the chooser has closed.
  const isOpen = useRef(false);
  const [date, setDate] = useState(today);
  const [meal, setMeal] = useState<Meal>(() => defaultMeal(recipe.meals));
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);

  function openChange(next: boolean) {
    if (next) {
      // Each opening starts afresh, from today and the recipe's usual meal.
      setDate(today);
      setMeal(defaultMeal(recipe.meals));
      setFailed(false);
      onOpen();
    }
    isOpen.current = next;
    setOpen(next);
  }

  async function add() {
    setAdding(true);
    setFailed(false);
    try {
      await api.addMealPlanEntry({ plan_date: date, meal, recipe_id: recipe.id, servings: null });
      isOpen.current = false;
      setOpen(false);
      onAdded(date, meal);
    } catch {
      if (isOpen.current) setFailed(true);
      else onFailedClosed(date, meal);
    } finally {
      setAdding(false);
    }
  }

  return (
    <Popover
      title="Add to plan"
      align="start"
      // Wide enough for the four meals on one row; on a phone, the screen less
      // the page's padding on each side, safe-area insets and all.
      className={cn(
        "w-96 max-w-none",
        "phone:w-[calc(100vw-var(--legacy-page-gutter-left)-var(--legacy-page-gutter-right))]",
      )}
      open={open}
      onOpenChange={openChange}
      trigger={trigger}
    >
      <div className="flex flex-col gap-4">
        <Field label="Day" className="max-w-none">
          <Select
            options={dayOptions(today)}
            value={date}
            onValueChange={(next) => {
              if (next) setDate(next);
            }}
          />
        </Field>
        {/* Labelled where it can be seen, as the day is; the group keeps its
            own name, since a toggle group is not a field's control. */}
        <Field label="Meal" className="max-w-none">
          <ToggleGroup
            label="Meal"
            fill
            value={meal}
            onValueChange={setMeal}
            options={MEALS.map((m) => ({ value: m, label: MEAL_LABELS[m] }))}
          />
        </Field>
        {failed && (
          <Alert variant="destructive" className="max-w-none">
            Couldn't add it to the plan. Try again.
          </Alert>
        )}
        {/* A click's state is drawn before the next click, so a double tap adds once. */}
        <Button variant="primary" disabled={adding} onClick={add}>
          Add to {dayName(date)}
        </Button>
      </div>
    </Popover>
  );
}
