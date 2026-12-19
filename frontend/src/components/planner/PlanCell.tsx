import { cn } from "@rudehn/ui";
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react";

import type { Meal } from "../../api";
import { isPlacingDrag, type CellDrop, type CellTarget } from "./placing";

/**
 * One day's one meal slot: whatever is drawn in it, and where something can
 * be put.
 *
 * While something is being placed the whole cell is the target: one button
 * laid over all of it, so a press anywhere places, and never lands on a meal's
 * link or menu underneath by accident. What is in it is out of reach then, by
 * Tab as well as by press.
 *
 * A drag can be let go on the cell, which lights while the drag is over it.
 */
export function PlanCell({
  date,
  meal,
  target,
  drop,
  marked = false,
  className,
  children,
}: {
  date: string;
  meal: Meal;
  /** What a press on the cell does while something is being placed. */
  target: CellTarget | null;
  /** What a drop on the cell does while something is dragged; null where it cannot go. */
  drop: CellDrop | null;
  /** Whether it is an open night a suggestion being placed is for. */
  marked?: boolean;
  className?: string;
  children: ReactNode;
}) {
  // Whether what is dragged is over this cell. Let go of as soon as there is
  // no drag, so a drag that ended without leaving the cell leaves no mark.
  const [over, setOver] = useState(false);
  if (over && !drop) setOver(false);

  // What held the focus here can go: a target once it is pressed, a meal once
  // it is removed. The cell keeps it then, so Tab goes on from where it was.
  const cell = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    if (focused.current && document.activeElement === document.body) {
      cell.current?.focus({ preventScroll: true });
    }
  });

  // Taken only where something can be put, and only from the planner's own
  // drags: anywhere else, and for a file or text from elsewhere, the browser
  // shows that a drop does nothing, and does nothing.
  const accept = drop
    ? (event: DragEvent) => {
        if (!isPlacingDrag(event.dataTransfer)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = drop.effect(event.altKey);
        setOver(true);
      }
    : undefined;

  return (
    <div
      ref={cell}
      tabIndex={-1}
      onFocus={() => (focused.current = true)}
      onBlur={(event) => {
        // Gone somewhere else, rather than nowhere.
        if (event.relatedTarget) focused.current = false;
      }}
      data-cell={`${date}|${meal}`}
      data-target={target ? "" : undefined}
      data-over={over ? "" : undefined}
      data-marked={marked ? "" : undefined}
      onDragEnter={accept}
      onDragOver={accept}
      onDragLeave={(event) => {
        // Not when the pointer only crosses onto something in the cell.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={
        drop
          ? (event) => {
              if (!isPlacingDrag(event.dataTransfer)) return;
              event.preventDefault();
              setOver(false);
              drop.onDrop(event.altKey);
            }
          : undefined
      }
      className={cn(
        "relative isolate min-w-0 rounded-lg outline-none",
        over && "outline-2 outline-primary",
        className,
      )}
    >
      {target && (
        <button
          type="button"
          aria-label={target.name}
          onClick={target.onPlace}
          className={cn(
            "absolute inset-0 z-1 cursor-copy rounded-lg border-2 border-dashed",
            marked ? "border-primary bg-primary/15" : "border-input",
            "hover:border-solid hover:border-primary hover:bg-primary/20",
            "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
          )}
        />
      )}
      {over && <div aria-hidden="true" className="absolute inset-0 z-1 rounded-lg bg-primary/15" />}
      <div className="flex h-full min-w-0 flex-col gap-2" {...(target && { inert: "" })}>
        {children}
      </div>
    </div>
  );
}
