import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

import {
  DRAG_QUIET_MS,
  copies,
  isOwnCell,
  isPlacingDrag,
  placeName,
  type CellDrop,
  type CellRef,
  type CellTarget,
  type Placing,
} from "./placing";

/** What is being put on the plan, by a press and then a cell or by a drag, and its cells' part in it. */
export interface Placement {
  /** What was chosen by pressing it, while the cells are its targets; null otherwise. */
  placing: Placing | null;
  /** Whether that is a suggestion, whose week's open nights are then marked. */
  suggesting: boolean;
  /** Chooses what the next cell pressed is for, in place of anything chosen before. */
  start: (next: Placing) => void;
  /** Lets go of what was chosen, as Escape does. */
  cancel: () => void;
  /** Starts a drag, or ends it with null; what startDrag is given. */
  drag: (next: Placing | null) => void;
  /**
   * The target a cell is, or null when nothing is chosen, or when the cell is
   * the chosen meal's own: that is no place to put it, and the meal and its
   * menu stay in reach there.
   */
  targetFor: (cell: CellRef) => CellTarget | null;
  /**
   * The drop a cell takes, or null when nothing is dragged, or when the cell
   * is the dragged meal's own: a meal let go where it started stays as it was,
   * so that cell does not take the drop at all.
   */
  dropFor: (cell: CellRef) => CellDrop | null;
}

/**
 * Holds what is being put on the plan from its choosing to its cell, and hands
 * the two to `put`. Alt held as something is dropped is passed on, since it
 * copies a meal.
 *
 * The two ways exclude each other: a drag is another way to place, so starting
 * one lets go of what was chosen by pressing.
 */
export function usePlacement(
  put: (cell: CellRef, p: Placing, altKey: boolean) => void,
): Placement {
  const [placing, setPlacing] = useState<Placing | null>(null);
  // Kept here rather than in the drag's data, which a browser lets no one
  // read until the drop, while the cells need it as soon as they are hovered.
  const [dragging, setDragging] = useState<Placing | null>(null);
  useDragGuard(dragging, setDragging);

  // Not an Escape something else has already answered: a meal's controls, the
  // search's suggestions.
  useEffect(() => {
    if (!placing) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setPlacing(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [placing]);

  return {
    placing,
    suggesting: placing?.kind === "recipe" && placing.suggestion === true,
    start: setPlacing,
    cancel: () => setPlacing(null),
    drag: (next) => {
      setDragging(next);
      if (next) setPlacing(null);
    },
    targetFor: (cell) =>
      placing && !isOwnCell(placing, cell)
        ? {
            name: placeName(placing, cell),
            onPlace: () => {
              setPlacing(null);
              put(cell, placing, false);
            },
          }
        : null,
    dropFor: (cell) =>
      dragging && !isOwnCell(dragging, cell)
        ? {
            effect: (altKey) => (copies(dragging, altKey) ? "copy" : "move"),
            onDrop: (altKey) => {
              setDragging(null);
              put(cell, dragging, altKey);
            },
          }
        : null,
  };
}

/**
 * Watches over one of the planner's drags while it is in the air.
 *
 * Only a cell takes what is dragged. Anywhere else is told the drop does
 * nothing, or a field there would take the title the drag carries as text.
 *
 * And the drag is over, whatever was missed, once the pointer moves after
 * the drag's own events have stopped: a browser sends no pointer events
 * while it drags, and its drag events keep coming while it does (`drag` at
 * the row even while the pointer is outside the window). A row that went
 * while it was dragged may never hear its drag end (Firefox does not tell a
 * row no longer in the page), and a drag left in the air would keep the
 * cells taking drops. A pointer event while the drag's events still come is a
 * stray one, and is not its end.
 *
 * `setDragging` is the state the drag is kept in, which a lost drag sets to
 * null.
 */
function useDragGuard(
  dragging: Placing | null,
  setDragging: Dispatch<SetStateAction<Placing | null>>,
) {
  useEffect(() => {
    if (!dragging) return;
    let heard = Date.now();
    const hear = () => (heard = Date.now());
    function refuse(event: DragEvent) {
      const data = event.dataTransfer;
      if (event.defaultPrevented || !data || !isPlacingDrag(data)) return;
      event.preventDefault();
      data.dropEffect = "none";
    }
    function over() {
      if (Date.now() - heard > DRAG_QUIET_MS) setDragging(null);
    }
    const dragEvents = ["drag", "dragenter", "dragover"] as const;
    for (const type of dragEvents) window.addEventListener(type, hear, true);
    window.addEventListener("dragenter", refuse);
    window.addEventListener("dragover", refuse);
    window.addEventListener("pointermove", over);
    return () => {
      for (const type of dragEvents) window.removeEventListener(type, hear, true);
      window.removeEventListener("dragenter", refuse);
      window.removeEventListener("dragover", refuse);
      window.removeEventListener("pointermove", over);
    };
  }, [dragging, setDragging]);
}
