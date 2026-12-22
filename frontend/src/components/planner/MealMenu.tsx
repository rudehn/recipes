import { Button, Popover } from "@rudehn/ui";
import { Ellipsis } from "lucide-react";
import { forwardRef, useEffect, useRef, useState, type ComponentProps } from "react";
import { createPortal } from "react-dom";

import type { EntryCost, PlannedMeal } from "../../api";
import { formatWeekday, fromISODate } from "../../dates";
import { MealControls, type MealActions, type MealControlsHandle } from "./MealControls";

/** The "⋯" that opens a planned meal's controls, whichever frame they open in. */
export const MealMenuButton = forwardRef<
  HTMLButtonElement,
  { title: string } & Omit<ComponentProps<typeof Button>, "ref" | "size" | "title" | "aria-label">
>(function MealMenuButton({ title, ...props }, ref) {
  return (
    <Button
      ref={ref}
      {...props}
      variant="ghost"
      size="icon"
      className="size-11 shrink-0 [--button-ink:var(--muted-foreground)]"
      aria-label={`Actions for ${title}`}
    >
      <Ellipsis aria-hidden="true" />
    </Button>
  );
});

/**
 * A planned meal's "⋯" and the controls it opens beside the meal. Move to…
 * and Copy to… are a drag's equivalent, for a press or the keyboard: they
 * start placing the meal, and the cells are then the targets, as for a pick.
 */
export function MealMenu({
  meal,
  cost,
  onStartPlacing,
  ...actions
}: MealActions & {
  meal: PlannedMeal;
  cost: EntryCost | undefined;
  onStartPlacing: (meal: PlannedMeal, copy: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const handle = useRef<MealControlsHandle>(null);
  const popup = useRef<HTMLDivElement>(null);

  // The keyboard's way off the controls, held the same way: focus that leaves
  // them is brought back, to where it left from.
  useEffect(() => {
    if (!open || !holding) return;
    function onFocusIn(event: FocusEvent) {
      const inside = popup.current;
      if (!inside || inside.contains(event.target as Node)) return;
      const from = event.relatedTarget as HTMLElement | null;
      (from && inside.contains(from) ? from : inside).focus();
    }
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [open, holding]);

  return (
    <>
      {/* Takes the press that closes the controls while they have something to
          finish: the page under it would act on the press too, and turning the
          week or following a link would take the question with it. */}
      {open &&
        holding &&
        createPortal(
          <div
            data-backdrop=""
            className="fixed inset-0 z-[calc(var(--z-modal)-1)]"
            // The popover leaves this press alone, as one on something added
            // to the page after it opened.
            onClick={() => handle.current?.dismiss()}
          />,
          document.body,
        )}
      <Popover
        ref={popup}
        title={`${formatWeekday(fromISODate(meal.plan_date))} ${meal.meal}`}
        align="end"
        className="max-h-(--available-height) w-88 max-w-[calc(100vw-1rem)] overflow-y-auto font-sans tracking-normal"
        open={open}
        onOpenChange={(next) => {
          if (next) setOpen(true);
          // Not while the controls are fading out, when there is nothing to ask.
          else if (handle.current) handle.current.dismiss();
          else setOpen(false);
        }}
        trigger={<MealMenuButton title={meal.recipe.title} />}
      >
        <MealControls
          {...actions}
          ref={handle}
          meal={meal}
          cost={cost}
          onStartPlacing={onStartPlacing}
          onHold={setHolding}
          onClose={() => setOpen(false)}
        />
      </Popover>
    </>
  );
}
