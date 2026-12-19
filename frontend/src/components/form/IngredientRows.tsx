/**
 * The recipe's ingredients as rows of quantity, unit and name, put in order by
 * dragging a handle on each, with a way to add one and to remove any.
 */

import { Button, cn, Fieldset, Input } from "@rudehn/ui";
import { Plus, X } from "lucide-react";
import { useRef, useState } from "react";

import { moveItem } from "../../reorder";
import { useDragReorder } from "../../useDragReorder";
import { emptyRow, type IngredientDraft } from "./ingredientDrafts";

/** The six dots a row is dragged by. Drawn rather than typed: "⠿" is a braille
 *  character, and how big and how dark it comes out is up to each platform's font. */
function GripGlyph() {
  return (
    <svg className="fill-current" viewBox="0 0 10 16" aria-hidden="true">
      {[3, 8, 13].map((y) =>
        [2.5, 7.5].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.5" />),
      )}
    </svg>
  );
}

/*
 * A grid track's automatic minimum is its content's, and an <input>'s is the ~180px its
 * default size attribute asks for, so without min-w-0 on the fields these tracks would not
 * shrink below about 440px however narrow the form got, and would overflow instead.
 */
const FIELD = "min-w-0";

export function IngredientRows({
  rows,
  onChange,
}: {
  rows: IngredientDraft[];
  onChange: (update: (rows: IngredientDraft[]) => IngredientDraft[]) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  // Said aloud after a row is moved, since a screen reader would not see it go.
  const [moved, setMoved] = useState("");
  const reorder = useDragReorder(list, rows.length, (from, to) => {
    onChange((rows) => moveItem(rows, from, to));
    const name = rows[from].name.trim() || "Ingredient";
    setMoved(`${name} moved to ${to + 1} of ${rows.length}`);
  });
  const dragging = reorder.dragging !== null;

  function update(index: number, patch: Partial<IngredientDraft>) {
    onChange((rows) => rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function remove(index: number) {
    onChange((rows) => (rows.length > 1 ? rows.filter((_, i) => i !== index) : rows));
  }

  return (
    <Fieldset
      legend="Ingredients"
      hint={
        <>
          Quantity and unit are optional; leave them blank for “to taste”.
          Fractions like “1 1/2” and “3/4” work.
        </>
      }
    >
      {/* The rows are this list's only children: the drag measures them. */}
      <div
        ref={list}
        // Wider apart on a phone, where a row's own 8px between its lines must stay the smaller.
        className={cn("flex flex-col gap-1.5 phone:gap-4", dragging && "select-none")}
      >
        {rows.map((row, i) => {
          const lifted = reorder.dragging === i;
          return (
            <div
              key={row.id}
              style={reorder.rowStyle(i)}
              // 90px of quantity plus 110px of unit plus a name plus a delete button does not
              // fit a phone. The name takes the line above the amounts it is the name of,
              // which is also the order the row is read in. The handle stands beside both.
              className={cn(
                "grid grid-cols-[auto_90px_110px_1fr_auto] items-center gap-2",
                "phone:grid-cols-[auto_1fr_1fr_auto]",
                // The rows it passes slide aside to show where it would land. Only then: once
                // it is let go they are already in their new places, and sliding back from
                // where they were drawn would be a jump.
                dragging &&
                  !lifted &&
                  "transition-transform duration-(--duration-base) motion-reduce:transition-none",
                lifted && "relative z-1 rounded-sm bg-card shadow-md",
              )}
            >
              <Button
                size="icon"
                variant="ghost"
                // Narrower than the other icon buttons: six dots need no more, and the name
                // field is worth the width, except under a finger, which needs 44px. On a phone
                // it stands the height of both lines. A finger on it drags the row, never the
                // page.
                className={cn(
                  "w-5.5 cursor-grab touch-none pointer-coarse:w-11",
                  "phone:col-start-1 phone:row-span-2 phone:row-start-1 phone:h-full",
                  lifted && "cursor-grabbing",
                )}
                aria-label={`Move ${row.name.trim() || "ingredient"}`}
                title="Drag to reorder, or use the arrow keys"
                {...reorder.handleProps(i)}
              >
                <GripGlyph />
              </Button>
              <Input
                className={cn(FIELD, "phone:col-start-2 phone:row-start-2")}
                aria-label="Quantity"
                placeholder="Qty"
                value={row.quantity}
                onChange={(e) => update(i, { quantity: e.target.value })}
              />
              <Input
                className={cn(FIELD, "phone:col-start-3 phone:row-start-2")}
                aria-label="Unit"
                placeholder="Unit"
                value={row.unit}
                onChange={(e) => update(i, { unit: e.target.value })}
              />
              <Input
                className={cn(FIELD, "phone:col-span-2 phone:col-start-2 phone:row-start-1")}
                aria-label="Ingredient name"
                placeholder="Ingredient"
                value={row.name}
                onChange={(e) => update(i, { name: e.target.value })}
              />
              <Button
                size="icon"
                variant="ghost"
                className="phone:col-start-4 phone:row-start-1"
                aria-label="Remove ingredient"
                onClick={() => remove(i)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
          );
        })}
      </div>
      <p className="sr-only m-0" role="status">
        {moved}
      </p>
      <Button
        className="mt-1.5 self-start"
        variant="outline"
        size="sm"
        onClick={() => onChange((rows) => [...rows, emptyRow()])}
      >
        <Plus aria-hidden="true" />
        Add ingredient
      </Button>
    </Fieldset>
  );
}
