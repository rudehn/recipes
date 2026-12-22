import { Alert, Button, Dialog, Field, Textarea, cn } from "@rudehn/ui";
import { X } from "lucide-react";
import { useRef, useState } from "react";

import {
  api,
  type CartResult,
  type Modality,
  type PastedLine,
  type PastePlan,
} from "../api";
import { unavailableNote } from "../groceries";
import { CART_PROBLEM_LABELS, unsizedLabel } from "../issues";
import { sendFailure } from "../sendFailure";
import { dialogPresence, useDialogData, type DialogPresence } from "../useDialogData";
import { errorMessage } from "../useLoad";
import { CartStepper } from "./CartStepper";
import { CollectBy } from "./groceries/CollectBy";
import { PLAIN_LIST, RULED, TEXT_BUTTON } from "./groceries/styles";
import { ProductImage } from "./ProductImage";
import { ProductPickerModal } from "./ProductPicker";

const money = (n: number) => `$${n.toFixed(2)}`;

const itemCount = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/**
 * The text being pasted, kept on this device until it is sent. A per-device
 * convenience - closing the panel by accident should not lose a list typed
 * out by hand - so every read and write is guarded: storage can be absent,
 * and in some contexts it throws.
 */
const DRAFT_KEY = "paste-list-draft";

function readDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveDraft(text: string) {
  try {
    if (text.trim()) localStorage.setItem(DRAFT_KEY, text);
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Only a convenience; the list on screen is unaffected.
  }
}

/** How a pasted list is read, under the box it is pasted into. */
const HINT =
  "One item per line, or commas on a single line. “eggs x2” orders two; " +
  "“2 lb ground beef” orders enough to cover it. Lines already ticked off are left out.";

const NOTE = "m-0 text-sm text-pretty text-muted-foreground";

const PLACEHOLDER = "milk\neggs x2\n2 lb ground beef\npaper towels";

/**
 * A shopping list pasted from anywhere, sent straight to the Kroger cart.
 *
 * Nothing here touches the grocery list, the planner or the pantry: the text
 * is read, matched, reviewed and sent. The review is still not optional. The
 * cart is write-only (ADR 4), so every product and every count is on screen
 * before anything goes, and the send is planned again on the server from
 * the same text rather than trusting what the page shows.
 *
 * Unlike the grocery list's review, a line that cannot be ordered stays in
 * its place, with the reason and a way to choose the product. There is
 * nowhere else to put a pasted line right, and a line that moved out from
 * under the reader could not be checked against the list they pasted.
 */
export function PasteToCart({
  modality,
  onModality,
  onSent,
  onUnknown,
  onClose,
  open,
  onOpenChangeComplete,
}: DialogPresence & {
  modality: Modality;
  onModality: (modality: Modality) => void;
  onSent: (result: CartResult) => void;
  /** A send whose outcome is not known to this page: what it shows is asked for again. */
  onUnknown: () => void;
  onClose: () => void;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState(readDraft);
  const [plan, setPlan] = useState<PastePlan | null>(null);
  // The text the plan is of, which is what is sent: the box can be typed in
  // while it is looked up, and nothing goes that was not reviewed.
  const [planned, setPlanned] = useState("");
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Counts the shopper set by hand, by key. A count back at the worked-out
  // one is dropped, so an untouched line sends exactly what the server plans.
  const [quantities, setQuantities] = useState<ReadonlyMap<string, number>>(new Map());
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [picking, setPicking] = useState<PastedLine | null>(null);
  const { data: pickingShown, dialog: pickerDialog } = useDialogData(picking);

  function edit(next: string) {
    setText(next);
    saveDraft(next);
  }

  /**
   * Look the list up. `keep` holds on to the counts and removals already
   * made, for a lookup that follows a product being chosen rather than the
   * text being changed.
   */
  async function find(keep = false) {
    setFinding(true);
    setError(null);
    try {
      const asked = keep ? planned : text;
      const next = await api.pastePreview(asked);
      setPlan(next);
      setPlanned(asked);
      if (!keep) {
        setQuantities(new Map());
        setRemoved(new Set());
      }
    } catch (cause) {
      setError(errorMessage(cause, "Could not look this list up at Kroger."));
    } finally {
      setFinding(false);
    }
  }

  async function choose(line: PastedLine, change: () => Promise<void>) {
    setPicking(null);
    setError(null);
    try {
      await change();
    } catch (cause) {
      setError(errorMessage(cause, `Could not change the product for ${line.name}.`));
      return;
    }
    await find(true);
  }

  function quantityOf(line: PastedLine): number {
    return quantities.get(line.key) ?? line.quantity;
  }

  function setQuantity(line: PastedLine, next: number) {
    setQuantities((prev) => {
      const changed = new Map(prev);
      if (next === line.quantity) changed.delete(line.key);
      else changed.set(line.key, next);
      return changed;
    });
  }

  function toggleRemoved(line: PastedLine) {
    setRemoved((prev) => {
      const next = new Set(prev);
      if (next.has(line.key)) next.delete(line.key);
      else next.add(line.key);
      return next;
    });
  }

  /**
   * Not routed through `useAction`: what came back matters. The server plans
   * again as it sends, so how many actually reached the cart is its answer
   * rather than the count on screen.
   */
  async function send() {
    setSending(true);
    setError(null);
    try {
      const result = await api.pasteToCart(
        planned,
        modality,
        Object.fromEntries(quantities),
        [...removed],
      );
      if (text === planned) saveDraft("");
      onSent(result);
    } catch (cause) {
      // Unlike the grocery list's send, this one is stored under no id, so
      // sending it again after a lost answer could add it twice.
      const failure = sendFailure(
        cause,
        "Check your Kroger cart before sending this again: it could add the list twice.",
      );
      setError(failure.message);
      setSending(false);
      if (!failure.definite) onUnknown();
    }
  }

  const dialog = {
    title: "Paste a list for the cart",
    ...dialogPresence({ open, onOpenChangeComplete }),
    className: "sm:max-w-2xl",
    // Held open while it sends: what went is the one thing that cannot be looked up later.
    onOpenChange: (next: boolean) => {
      if (!next && !sending) onClose();
    },
    initialFocus: box,
  };
  const failure = error && (
    <Alert variant="destructive" className="max-w-none">
      {error}
    </Alert>
  );

  if (plan === null) {
    return (
      <Dialog
        {...dialog}
        footer={
          <Button
            variant="primary"
            onClick={() => find()}
            disabled={finding || text.trim() === ""}
          >
            {finding ? "Looking…" : "Find at Kroger"}
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          {failure}
          <Field label="Your shopping list" hint={HINT} className="max-w-none">
            <Textarea
              ref={box}
              // Grows with the list, so a week's shopping is seen whole rather
              // than scrolled inside a box; past that the box scrolls.
              rows={Math.min(16, Math.max(6, text.split("\n").length + 1))}
              value={text}
              placeholder={PLACEHOLDER}
              onChange={(e) => edit(e.target.value)}
            />
          </Field>
        </div>
      </Dialog>
    );
  }

  const sendable = plan.lines.filter((line) => !line.problem && !removed.has(line.key));
  // What the shelf prices add up to for the counts on screen. "About",
  // because a weight-sold item is charged for what is actually weighed.
  const total = sendable.reduce(
    (sum, line) =>
      sum + quantityOf(line) * (line.product ? (line.product.promo ?? line.product.regular) : 0),
    0,
  );

  return (
    <Dialog
      {...dialog}
      footer={
        <>
          <CollectBy value={modality} onChange={onModality} />
          <Button
            variant="primary"
            onClick={send}
            disabled={sending || finding || sendable.length === 0}
          >
            {sending
              ? "Sending…"
              : sendable.length === 0
                ? "Nothing to send"
                : `Send ${itemCount(sendable.length)} to Kroger`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {failure}

        <div className="flex items-center justify-between gap-3 text-sm text-foreground">
          <span>
            {itemCount(sendable.length)} to send
            {total > 0 && <> · about {money(total)}</>}
          </span>
          <Button variant="outline" size="sm" onClick={() => setPlan(null)} disabled={sending}>
            Edit list
          </Button>
        </div>

        {plan.lines.length === 0 ? (
          <p className={NOTE}>Nothing in that text reads as something to buy.</p>
        ) : (
          <ul className={PLAIN_LIST} aria-label="Pasted lines" aria-busy={finding}>
            {plan.lines.map((line) => (
              <PasteRow
                key={line.key}
                line={line}
                quantity={quantityOf(line)}
                modality={modality}
                removed={removed.has(line.key)}
                onQuantity={(next) => setQuantity(line, next)}
                onToggleRemoved={() => toggleRemoved(line)}
                onChoose={() => setPicking(line)}
              />
            ))}
          </ul>
        )}

        {plan.ticked.length > 0 && (
          <p className={NOTE}>
            Left out because they were ticked off: {plan.ticked.join(", ")}.
          </p>
        )}
      </div>

      {pickingShown && (
        <ProductPickerModal
          {...pickerDialog}
          line={pickingShown}
          offerNone={false}
          onPick={(productId) => {
            const line = pickingShown;
            if (productId) void choose(line, () => api.setMatch(line.key, productId));
          }}
          onForget={() => {
            const line = pickingShown;
            void choose(line, () => api.forgetMatch(line.key));
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </Dialog>
  );
}

/**
 * One pasted line: how many, the shopper's word for it, Kroger's, and the
 * way to change or drop it.
 *
 * A line taken off stays where it was, struck through, with a way to put it
 * back - the same reasoning as a grocery mark: a row that vanishes when
 * tapped cannot be un-tapped.
 */
function PasteRow({
  line,
  quantity,
  modality,
  removed,
  onQuantity,
  onToggleRemoved,
  onChoose,
}: {
  line: PastedLine;
  quantity: number;
  modality: Modality;
  removed: boolean;
  onQuantity: (next: number) => void;
  onToggleRemoved: () => void;
  onChoose: () => void;
}) {
  const orderable = !line.problem && !removed;
  const { product } = line;
  const unavailable = unavailableNote(line.unavailable, modality);

  return (
    <li
      className={cn(
        RULED,
        "grid items-center gap-x-4 gap-y-2 py-3 first:pt-0",
        "grid-cols-[--spacing(32)_minmax(0,1fr)_minmax(0,1.2fr)_auto]",
        "phone:grid-cols-[--spacing(32)_minmax(0,1fr)_auto]",
      )}
    >
      {/* Held open at the stepper's width, so the names stay in one column
          whether or not the line can be counted. */}
      <span>
        {orderable && <CartStepper name={line.name} quantity={quantity} onChange={onQuantity} />}
      </span>

      <span className={cn("min-w-0 text-sm text-foreground", removed && "line-through opacity-56")}>
        <span className="font-medium wrap-anywhere">{line.name}</span>
        {line.amount && (
          <span className="block text-xs text-muted-foreground">for {line.amount}</span>
        )}
      </span>

      <span className="flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground phone:order-1 phone:col-span-3">
        {removed ? (
          <span>
            Taken off this order{" "}
            <button
              type="button"
              className={TEXT_BUTTON}
              aria-label={`Put ${line.name} back`}
              onClick={onToggleRemoved}
            >
              Put back
            </button>
          </span>
        ) : (
          <>
            {product && <ProductImage src={product.image} />}
            <span className="min-w-0 wrap-anywhere">
              {product && (
                <>
                  {product.description}
                  {product.size && ` · ${product.size}`}
                  {" · "}
                  <span className="font-medium whitespace-nowrap text-foreground">
                    {money(product.promo ?? product.regular)}
                  </span>
                </>
              )}
              {line.problem && (
                <span className="text-warning-text">
                  {product ? " · " : ""}
                  {CART_PROBLEM_LABELS[line.problem]}
                </span>
              )}
              {unavailable && !line.problem && (
                <span className="text-warning-text"> · {unavailable}</span>
              )}
              {line.issue === "unsized" && line.amount && (
                <span className="text-warning-text">
                  {" "}
                  · {unsizedLabel(line.amount, product?.size)}
                </span>
              )}{" "}
              <button
                type="button"
                className={TEXT_BUTTON}
                // The visible words, then which line: "Change" alone says
                // nothing to someone who cannot see where it sits.
                aria-label={`${product ? "Change the product" : "Choose a product"} for ${line.name}`}
                onClick={onChoose}
              >
                {product ? "Change" : "Choose a product"}
              </button>
            </span>
          </>
        )}
      </span>

      <span className="size-(--control-height)">
        {!removed && (
          <Button
            size="icon"
            variant="ghost"
            aria-label={`Take ${line.name} off this order`}
            onClick={onToggleRemoved}
          >
            <X aria-hidden="true" />
          </Button>
        )}
      </span>
    </li>
  );
}
