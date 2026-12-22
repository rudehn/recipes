import { Button, Popover, Stepper } from "@rudehn/ui";
import { Timer } from "lucide-react";
import { useState } from "react";

/** Where a hand-set timer's minutes start, and how many it can have. */
const FIRST = 5;
const MOST = 180;

/**
 * Set a timer, for a step whose text gives no time: a number of minutes and
 * Start, in a popover beside the button.
 */
export function TimerChooser({ onStart }: { onStart: (minutes: number) => void }) {
  const [open, setOpen] = useState(false);
  const [minutes, setMinutes] = useState<number | null>(FIRST);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Popover
        title="Set a timer"
        align="start"
        className="w-64 font-sans tracking-normal"
        open={open}
        onOpenChange={setOpen}
        trigger={
          <Button variant="outline">
            <Timer aria-hidden="true" />
            Set a timer
          </Button>
        }
      >
        <div className="flex items-center gap-3">
          <Stepper
            label="Minutes"
            value={minutes}
            min={1}
            max={MOST}
            decrementLabel="A minute less"
            incrementLabel="A minute more"
            onValueChange={setMinutes}
          />
          <span className="text-base text-muted-foreground">min</span>
        </div>
        <Button
          variant="primary"
          className="mt-3 w-full"
          disabled={minutes === null}
          onClick={() => {
            if (minutes === null) return;
            setOpen(false);
            onStart(minutes);
          }}
        >
          Start
        </Button>
      </Popover>
      <p className="m-0 text-sm text-muted-foreground">
        This step gives no time. Timers start from a time in the text, like 12 minutes.
      </p>
    </div>
  );
}
