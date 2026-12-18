import { Alert, Button, Field, Popover, Select, ToggleGroup } from "@rudehn/ui";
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
 * keeps the choice, so trying again is one tap too.
 */
export function AddToPlan({
  recipe,
  today,
  trigger,
  onAdded,
}: {
  recipe: Pick<Recipe, "id" | "meals">;
  today: string;
  trigger: ReactElement;
  onAdded: (date: string, meal: Meal) => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [meal, setMeal] = useState<Meal>(() => defaultMeal(recipe.meals));
  const [adding, setAdding] = useState(false);
  const [failed, setFailed] = useState(false);
  // The state is a render behind a second tap that lands before it; the ref is not.
  const inFlight = useRef(false);

  function openChange(next: boolean) {
    if (next) {
      // Each opening starts afresh, from today and the recipe's usual meal.
      setDate(today);
      setMeal(defaultMeal(recipe.meals));
      setFailed(false);
    }
    setOpen(next);
  }

  async function add() {
    if (inFlight.current) return;
    inFlight.current = true;
    setAdding(true);
    setFailed(false);
    try {
      await api.addMealPlanEntry({ plan_date: date, meal, recipe_id: recipe.id, servings: null });
      setOpen(false);
      onAdded(date, meal);
    } catch {
      setFailed(true);
    } finally {
      inFlight.current = false;
      setAdding(false);
    }
  }

  return (
    <Popover
      title="Add to plan"
      align="start"
      // Wide enough for the four meals on one row; on a phone, the screen less
      // the page's padding on each side.
      className="w-96 max-w-none phone:w-[calc(100vw-var(--spacing)*8)]"
      open={open}
      onOpenChange={openChange}
      trigger={trigger}
    >
      <div className="flex flex-col gap-4">
        <Field label="Day">
          <Select
            options={dayOptions(today)}
            value={date}
            onValueChange={(next) => {
              if (next) setDate(next);
            }}
          />
        </Field>
        <ToggleGroup
          label="Meal"
          fill
          value={meal}
          onValueChange={setMeal}
          options={MEALS.map((m) => ({ value: m, label: MEAL_LABELS[m] }))}
        />
        {failed && (
          <Alert variant="destructive" className="max-w-none">
            Couldn't add it to the plan. Try again.
          </Alert>
        )}
        <Button variant="primary" disabled={adding} onClick={add}>
          Add to {dayName(date)}
        </Button>
      </div>
    </Popover>
  );
}
