import { Alert, Button, Input } from "@rudehn/ui";
import { type Ref, useState } from "react";

import { api, type EditedLine, type IngredientLine } from "../api";
import { formatAmount, parseQuantity } from "../quantity";
import { errorMessage } from "../useLoad";

/**
 * One recipe line, edited where it is shown.
 *
 * The same three fields as the recipe form, saved by id so the line keeps
 * its place and the links to it. "Read it again" asks the importer what it
 * makes of the line now and fills the fields with the answer, unsaved, so
 * the cook decides. Its own failures show first in the form, beside the
 * fields they are about; `onStart` tells the page an action has started, so
 * whatever an earlier one left on screen clears. Escape is Cancel.
 */
export function LineFixer({
  line,
  firstFieldRef,
  onStart,
  onSaved,
  onCancel,
}: {
  line: IngredientLine;
  /** The Quantity field, for the caller to put focus in as the fixer opens. */
  firstFieldRef?: Ref<HTMLInputElement>;
  onStart?: () => void;
  onSaved: (edited: EditedLine) => void;
  onCancel: () => void;
}) {
  const started = line.quantity === null ? "" : formatAmount(line.quantity);
  const [quantity, setQuantity] = useState(started);
  const [unit, setUnit] = useState(line.unit ?? "");
  const [name, setName] = useState(line.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    onStart?.();
    const typed = quantity.trim();
    // An untouched quantity keeps its exact stored value: the display snaps
    // 0.33 to a third, and reading that back would quietly change it.
    const amount = typed === started ? line.quantity : parseQuantity(typed);
    // parseQuantity answers NaN, not null, for text it cannot read.
    if (amount !== null && Number.isNaN(amount)) {
      setError("Quantities are numbers or fractions like 1 1/2.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const [edited] = await api.editLines([
        { id: line.ingredient_id, name: name.trim(), quantity: amount, unit: unit.trim() || null },
      ]);
      onSaved(edited);
    } catch (cause) {
      setError(errorMessage(cause, "That did not save."));
      setBusy(false);
    }
  }

  async function readAgain() {
    // Its answer would land in fields that are already being saved.
    if (busy) return;
    onStart?.();
    setError(null);
    try {
      const [answer] = await api.rereadLines([line.ingredient_id]);
      setQuantity(answer.after.quantity === null ? "" : formatAmount(answer.after.quantity));
      setUnit(answer.after.unit ?? "");
      setName(answer.after.name);
    } catch (cause) {
      setError(errorMessage(cause, "Could not read the line again."));
    }
  }

  return (
    <form
      className="@container flex flex-col gap-2"
      onSubmit={save}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          onCancel();
        }
      }}
      aria-label={`Fix ${line.name}`}
    >
      {error && (
        <Alert variant="destructive" className="max-w-none">
          {error}
        </Alert>
      )}
      {/* The recipe form's row, in the space one line had; in a narrow card
          (a phone's, or the side column's) the name takes the top row, since
          in three fifths of the width it read "black beans, drained a", and
          the name is what a fix checks. */}
      <div className="grid grid-cols-2 gap-2 @md:grid-cols-5">
        <Input
          ref={firstFieldRef}
          aria-label="Quantity"
          placeholder="Qty"
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <Input aria-label="Unit" placeholder="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
        <Input
          className="col-span-2 row-start-1 @md:col-span-3 @md:row-start-auto"
          aria-label="Name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {line.source_line && (
        <p className="m-0 text-sm text-muted-foreground wrap-anywhere">The website wrote: {line.source_line}</p>
      )}
      <div className="flex flex-wrap gap-2">
        {/* Busy is aria-disabled, not disabled, so Save keeps focus while it waits. */}
        <Button type="submit" variant="primary" size="sm" aria-disabled={busy} disabled={!name.trim()}>
          Save
        </Button>
        <Button variant="outline" size="sm" onClick={readAgain}>
          Read it again
        </Button>
        <Button variant="outline" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
