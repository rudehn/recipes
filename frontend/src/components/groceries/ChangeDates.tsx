import { Button, Dialog, DialogClose, Field, Input } from "@rudehn/ui";

import { thisWeek } from "../../dates";
import { moveRange } from "../../groceries";

/**
 * The days the list is for. A date takes effect as it is picked, with the list
 * behind it following; Done only closes.
 */
export function ChangeDates({
  open,
  onOpenChange,
  start,
  end,
  onChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
}) {
  const change = (part: { start?: string; end?: string }) => {
    const next = moveRange({ start, end }, part);
    if (next) onChange(next.start, next.end);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Change dates"
      description="The list covers the meals planned from the first day to the last."
      footer={
        <>
          <Button
            variant="outline"
            onClick={() => {
              const week = thisWeek();
              onChange(week.start, week.end);
            }}
          >
            This week
          </Button>
          <DialogClose render={<Button variant="primary">Done</Button>} />
        </>
      }
    >
      <div className="grid grid-cols-2 gap-4 phone:grid-cols-1">
        <Field label="From" className="max-w-none">
          <Input type="date" value={start} onChange={(e) => change({ start: e.target.value })} />
        </Field>
        <Field label="To" className="max-w-none">
          <Input type="date" value={end} onChange={(e) => change({ end: e.target.value })} />
        </Field>
      </div>
    </Dialog>
  );
}
