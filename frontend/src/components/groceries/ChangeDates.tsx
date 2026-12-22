import { Button, Dialog, Field, Input } from "@rudehn/ui";
import { useState } from "react";

import { moveRange } from "../../groceries";
import { dialogPresence, type DialogPresence } from "../../useDialogData";

/**
 * The days the list is for, changed on Done. Not as they are typed: at the
 * keyboard a date field holds a date after every digit, most of them not the
 * one meant, and each would ask for a list and could drag the other end along.
 * Crossed ends are put right when a field is left, where it can be seen.
 */
export function ChangeDates({
  start,
  end,
  thisWeek,
  onChange,
  onClose,
  open,
  onOpenChangeComplete,
}: DialogPresence & {
  start: string;
  end: string;
  /** This week's list, which is where the week starts today. */
  thisWeek: { start: string; end: string };
  onChange: (start: string, end: string) => void;
  onClose: () => void;
}) {
  const [range, setRange] = useState({ start, end });
  // What the field being changed says, until it is left.
  const [typed, setTyped] = useState<Partial<typeof range>>({});
  const next = moveRange(range, typed) ?? range;

  function settle() {
    setRange(next);
    setTyped({});
  }

  function choose(chosen: typeof range) {
    onChange(chosen.start, chosen.end);
    onClose();
  }

  const field = (part: "start" | "end") => (
    <Input
      type="date"
      value={typed[part] ?? range[part]}
      onChange={(e) => setTyped({ [part]: e.target.value })}
      onBlur={settle}
    />
  );

  return (
    <Dialog
      {...dialogPresence({ open, onOpenChangeComplete })}
      onOpenChange={(opening) => {
        if (!opening) onClose();
      }}
      title="Change dates"
      description="The list covers the meals planned from the first day to the last."
      footer={
        <>
          <Button variant="outline" onClick={() => choose(thisWeek)}>
            This week
          </Button>
          <Button variant="primary" onClick={() => choose(next)}>
            Done
          </Button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <Field label="From" className="max-w-none">
          {field("start")}
        </Field>
        <Field label="To" className="max-w-none">
          {field("end")}
        </Field>
      </div>
    </Dialog>
  );
}
