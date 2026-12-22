import { cn } from "@rudehn/ui";
import { useEffect, useState } from "react";

/** How long a message stays when it is left alone: long enough to read and reach for. */
const STAYS_MS = 8000;

export interface ToastMessage {
  /** Tells one message from the next, so each gets its whole time. */
  id: number;
  text: string;
  onUndo: () => void;
}

/**
 * The last thing done, with a way to take it back, along the bottom of the
 * window. The region is always there: one added with its words already in it
 * is not read out. It waits while it is pointed at or focused, so nobody is
 * raced to the button, and the line's own button undoes it after that.
 */
export function Toast({
  message,
  onDone,
  lifted = false,
}: {
  message: ToastMessage | null;
  onDone: () => void;
  /** The review button stands under it, on a phone. */
  lifted?: boolean;
}) {
  const [held, setHeld] = useState(false);
  const id = message?.id;

  useEffect(() => {
    if (id === undefined || held) return;
    const timer = setTimeout(onDone, STAYS_MS);
    return () => clearTimeout(timer);
  }, [id, held, onDone]);

  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed bottom-10 left-10 z-30 font-sans tracking-normal",
        "phone:right-(--page-gutter-right) phone:left-(--page-gutter-left)",
        lifted
          ? "phone:bottom-[calc(var(--tab-bar-height)+env(safe-area-inset-bottom)+--spacing(18))]"
          : "phone:bottom-[calc(var(--tab-bar-height)+env(safe-area-inset-bottom)+--spacing(3))]",
      )}
    >
      {message && (
        <div
          key={message.id}
          className={cn(
            "pointer-events-auto flex w-fit max-w-full items-center gap-5 rounded-lg px-4",
            "bg-foreground text-sm text-background shadow-lg phone:w-full phone:justify-between",
          )}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
        >
          <span className="min-w-0 py-3 wrap-anywhere">{message.text}</span>
          <button
            type="button"
            className={cn(
              "min-h-(--control-height-comfortable) min-w-11 shrink-0 rounded-sm font-semibold underline",
              "underline-offset-2 pointer-coarse:text-base",
              "outline-background focus-visible:outline-2 focus-visible:-outline-offset-4",
            )}
            onClick={() => {
              setHeld(false);
              message.onUndo();
            }}
          >
            Undo
          </button>
        </div>
      )}
    </div>
  );
}
