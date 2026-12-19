import { Dialog } from "@rudehn/ui";
import { useRef, type ComponentProps } from "react";

import { formatWeekday, fromISODate } from "../../dates";
import { dialogPresence, type DialogPresence } from "../../useDialogData";
import { MealControls, type MealControlsHandle } from "./MealControls";

/**
 * A planned meal's controls on a phone, in a sheet. Move to… and Copy to… are
 * a phone's drag: a day and a meal chosen as chips, the way a pick is placed.
 */
export function MealSheet({
  open = true,
  onOpenChangeComplete,
  ...controls
}: DialogPresence & ComponentProps<typeof MealControls>) {
  const handle = useRef<MealControlsHandle>(null);
  const { meal } = controls;
  return (
    <Dialog
      title={`${formatWeekday(fromISODate(meal.plan_date))} ${meal.meal}`}
      className="font-sans tracking-normal"
      {...dialogPresence({ open, onOpenChangeComplete })}
      onOpenChange={(next) => {
        if (!next) handle.current?.dismiss();
      }}
    >
      <MealControls {...controls} ref={handle} />
    </Dialog>
  );
}
