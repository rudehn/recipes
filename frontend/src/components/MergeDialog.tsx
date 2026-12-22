import { Alert, Button, Dialog, DialogClose, Input, RadioGroup } from "@rudehn/ui";
import { type ComponentProps, useCallback, useMemo, useRef, useState } from "react";

import {
  api,
  type Conflict,
  type FoodSide,
  type IngredientSummary,
  type MergeChoices,
  type MergeNeed,
  type MergePreview,
  type MergeSide,
  type ProductSide,
  type StapleSide,
} from "../api";
import { matchesSearch, proposeDirection } from "../ingredients";
import { dialogPresence, type DialogPresence } from "../useDialogData";
import { useLoad } from "../useLoad";
import { PICKER_DESCRIPTION, PICKER_LIST, PICKER_NOTE, PICKER_ROW, PICKER_SEARCH } from "./pickerStyles";

export interface Merged {
  fromKey: string;
  fromName: string;
  toKey: string;
  toName: string;
}

const money = (n: number) => `$${n.toFixed(2)}`;

/**
 * Saying two names are one ingredient: find the other, see what changes, merge.
 *
 * Nothing changes until Merge is pressed. The preview is the server's, so
 * what it says will move is what the merge moves, and the choices it asks
 * for are exactly the ones the merge would refuse without (ADR 10).
 */
export function MergeDialog({
  ingredient,
  pair,
  onMerged,
  onClose,
  finalFocus,
  open = true,
  onOpenChangeComplete,
}: DialogPresence & {
  /** The ingredient whose page the dialog was opened from. */
  ingredient: IngredientSummary;
  /** A suggested pair to preview straight away, [from, to]. */
  pair?: readonly [string, string];
  onMerged: (merged: Merged) => void;
  onClose: () => void;
  /**
   * Where focus goes as the dialog closes, for when a merge has removed
   * the control that opened it; by default, back to that control.
   */
  finalFocus?: ComponentProps<typeof Dialog>["finalFocus"];
}) {
  const [chosen, setChosen] = useState<readonly [string, string] | null>(pair ?? null);
  const [query, setQuery] = useState("");
  const { data: listing } = useLoad(useCallback(() => api.listIngredients(), []));

  const candidates = useMemo(
    () =>
      (listing?.ingredients ?? []).filter(
        (i) => i.key !== ingredient.key && matchesSearch(i, query),
      ),
    [listing, ingredient.key, query],
  );

  function pick(other: IngredientSummary) {
    const [from, to] = proposeDirection(ingredient, other);
    setChosen([from.key, to.key]);
  }

  const merge = useMerge(chosen, onMerged);
  const searchBox = useRef<HTMLInputElement>(null);

  return (
    <Dialog
      title={chosen ? "Merge" : "Same as another ingredient"}
      {...dialogPresence({ open, onOpenChangeComplete })}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      initialFocus={chosen ? undefined : searchBox}
      finalFocus={finalFocus}
      footer={
        merge.preview && (
          <>
            <DialogClose render={<Button variant="outline">Cancel</Button>} />
            {/* Not ready until each question is answered, with focus on an
                answer; while it merges it keeps focus, so it is not disabled. */}
            <Button
              variant="primary"
              onClick={merge.run}
              disabled={!merge.ready}
              aria-disabled={merge.merging || undefined}
            >
              Merge
            </Button>
          </>
        )
      }
    >
      {chosen ? (
        <MergePreviewPanel merge={merge} onSwap={() => setChosen([chosen[1], chosen[0]])} />
      ) : (
        <>
          <div className={PICKER_SEARCH}>
            <Input
              ref={searchBox}
              aria-label="Find the ingredient"
              placeholder={`What else is “${ingredient.name}” called?`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className={PICKER_LIST}>
            {candidates.map((other) => (
              <button key={other.key} type="button" className={PICKER_ROW} onClick={() => pick(other)}>
                <span className={PICKER_DESCRIPTION}>{other.name}</span>
              </button>
            ))}
            {listing && candidates.length === 0 && <p className={PICKER_NOTE}>No other ingredient matches that.</p>}
          </div>
        </>
      )}
    </Dialog>
  );
}

/**
 * The preview of one direction, the answers given to it, and the merge.
 *
 * A new direction is a new question: its answers and any failure go with the
 * old one, and the old preview is not offered while the new one loads, so
 * neither can be acted on for the wrong pair.
 */
function useMerge(pair: readonly [string, string] | null, onMerged: (merged: Merged) => void) {
  // Each answer carries the pair it was asked for, so an answer to an
  // earlier direction is never taken for this one's.
  const { data, error, loading } = useLoad(
    useCallback(
      async () => ({ asked: pair, preview: pair ? await api.previewMerge(pair[0], pair[1]) : null }),
      [pair],
    ),
  );
  const [state, setState] = useState<MergeState>(() => freshMerge(pair));
  if (state.pair !== pair) setState(freshMerge(pair));

  const preview = !loading && data?.asked === pair ? data.preview : null;
  const ready = preview !== null && preview.needs.every((need) => state.choices[need] !== undefined);

  async function run() {
    if (!pair || !preview || state.merging) return;
    const [from, to] = pair;
    setState((s) => ({ ...s, merging: true, failure: null }));
    try {
      await api.merge(from, to, state.choices);
      onMerged({ fromKey: from, fromName: preview.from_name, toKey: to, toName: preview.to_name });
    } catch (cause) {
      setState((s) =>
        s.pair === pair
          ? { ...s, failure: cause instanceof Error ? cause.message : "That did not go through.", merging: false }
          : s,
      );
    }
  }

  return {
    preview,
    error: pair && !loading ? error : null,
    choices: state.choices,
    setChoices: (choices: MergeChoices) => setState((s) => ({ ...s, choices })),
    failure: state.failure,
    merging: state.merging,
    ready,
    run,
  };
}

interface MergeState {
  /** The direction the rest answers to. */
  pair: readonly [string, string] | null;
  choices: MergeChoices;
  failure: string | null;
  merging: boolean;
}

const freshMerge = (pair: MergeState["pair"]): MergeState => ({
  pair,
  choices: {},
  failure: null,
  merging: false,
});

type Merge = ReturnType<typeof useMerge>;

function MergePreviewPanel({ merge, onSwap }: { merge: Merge; onSwap: () => void }) {
  const { preview, choices, setChoices } = merge;

  if (merge.error) return <Alert variant="destructive" className="max-w-none">{merge.error}</Alert>;
  if (!preview) return <p className="m-0 text-sm text-muted-foreground">Looking…</p>;

  return (
    <div className="flex flex-col gap-3">
      {/* The question and the way to turn it round, on one line while they fit. */}
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 min-w-0 font-medium wrap-anywhere">
          Merge {preview.from_name} into {preview.to_name}
        </p>
        <Button className="shrink-0" variant="outline" size="sm" onClick={onSwap}>
          Swap
        </Button>
      </div>

      {/* Recipe titles and product descriptions wrap inside the dialog, however long a word. */}
      <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm wrap-anywhere">
        {preview.recipes.length > 0 && (
          <li>
            {preview.recipes.map((r) => r.title).join(", ")}{" "}
            {preview.recipes.length === 1 ? "keeps" : "keep"} saying “{preview.from_name}”, and{" "}
            {preview.recipes.length === 1 ? "shops" : "shop"} as {preview.to_name}.
          </li>
        )}
        <li>
          One grocery line, {preview.to_name}, instead of two.
        </li>
        <ConflictLine label="Product" need="product" preview={preview} describe={describeProduct} choices={choices} setChoices={setChoices} />
        <ConflictLine label="Food" need="food" preview={preview} describe={describeFood} choices={choices} setChoices={setChoices} />
        <ConflictLine label="Staple" need="staple" preview={preview} describe={describeStaple} choices={choices} setChoices={setChoices} />
      </ul>

      {merge.failure && <Alert variant="destructive" className="max-w-none">{merge.failure}</Alert>}
    </div>
  );
}

type Describe<T> = (side: T) => string;

const describeProduct: Describe<ProductSide> = (side) =>
  side.not_priced
    ? "not priced"
    : `${side.product ? `${side.product.description} ${money(side.product.promo ?? side.product.regular)}` : "a product"}${side.hand_picked ? " (your pick)" : ""}`;

const describeFood: Describe<FoodSide> = (side) =>
  side.skipped ? "doesn't count" : `${side.food?.description ?? "a food"}${side.hand_picked ? " (your choice)" : ""}`;

const describeStaple: Describe<StapleSide> = (side) =>
  `${side.name}, ${side.in_stock ? "in stock" : "out of stock"}`;

function ConflictLine<T>({
  label,
  need,
  preview,
  describe,
  choices,
  setChoices,
}: {
  label: string;
  need: MergeNeed;
  preview: MergePreview;
  describe: Describe<T>;
  choices: MergeChoices;
  setChoices: (next: MergeChoices) => void;
}) {
  const conflict = preview[need] as Conflict<T> | null;

  if (preview.needs.includes(need)) {
    const drawn: [MergeSide, string][] = [];
    if (conflict?.from_side) drawn.push(["from", describe(conflict.from_side)]);
    if (conflict?.to_side) drawn.push(["to", describe(conflict.to_side)]);
    // Told apart by what each holds where the preview can say, and otherwise
    // by whose it is: two hand picks at a store the app is not pricing are
    // both just "a product", and a question with no answers to pick from
    // would leave Merge disabled with nothing to say why.
    const options: [MergeSide, string][] =
      drawn.length === 2 && drawn[0][1] !== drawn[1][1]
        ? drawn
        : [
            ["from", `${preview.from_name}’s`],
            ["to", `${preview.to_name}’s`],
          ];
    // The question opens the item: a fieldset's legend is drawn outside the
    // item's first line. Its answers are control-height rows 8px apart, so
    // at the list's own 8px the question would float between two groups;
    // further off what is above it, it heads its own. Uncontrolled: a new
    // direction remounts the panel, and its answers start empty with it.
    return (
      <li className="mt-5">
        <RadioGroup
          label={`Which ${need} to keep?`}
          options={options.map(([value, text]) => ({ value, label: text }))}
          onValueChange={(side) => setChoices({ ...choices, [need]: side })}
        />
      </li>
    );
  }
  if (!conflict || conflict.keeps === null) return null;
  const [kept, other] =
    conflict.keeps === "from" ? [conflict.from_side, conflict.to_side] : [conflict.to_side, conflict.from_side];
  if (kept === null) return null;
  // Two names can hold the same thing - both matched the same product on
  // their own - and then nothing is being chosen over anything.
  const over = other === null || describe(other) === describe(kept) ? "" : `, kept over ${describe(other)}`;
  return (
    <li>
      {label}: {describe(kept)}
      {over}
    </li>
  );
}
