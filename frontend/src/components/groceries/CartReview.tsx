import { Alert, Button, Checkbox, Dialog, cn } from "@rudehn/ui";
import { ChevronDown } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";

import { api, type CartLine, type CartPlan, type CartResult, type Modality } from "../../api";
import { formatWhen } from "../../dates";
import { rangeLabel } from "../../home";
import { unavailableNote } from "../../groceries";
import { unsizedLabel } from "../../issues";
import { newSendId } from "../../sendId";
import { sendFailure } from "../../sendFailure";
import { dialogPresence, type DialogPresence } from "../../useDialogData";
import { useLoad } from "../../useLoad";
import { CartStepper } from "../CartStepper";
import { LoadFailure } from "../LoadError";
import { ProductImage } from "../ProductImage";
import { CollectBy } from "./CollectBy";
import { PLAIN_LIST, RULED, TEXT_BUTTON } from "./styles";

const NOTE = "m-0 text-sm text-pretty text-muted-foreground";

const itemCount = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

/**
 * What is about to be ordered, and the button that orders it.
 *
 * Everything here follows from one property of Kroger's cart: it can be
 * written and never read. Nothing can be checked afterwards and nothing taken
 * back out, so the products and the counts are both on screen before anything
 * goes. The counts come from what the week's meals add up to and are not
 * always one, and each can be changed: a person reading "1 × 12 ct, for 24
 * eggs" can do the sum the app could not.
 */
export function CartReview({
  start,
  end,
  sendId,
  settled,
  lastSent,
  modality,
  onModality,
  onSent,
  onUnknown,
  onClose,
  open,
  onOpenChangeComplete,
}: DialogPresence & {
  start: string;
  end: string;
  /**
   * Made once for each review that is opened and kept while a send is still
   * the same one: a send is stored under it before Kroger is asked, so
   * pressing Send again after an answer was lost gets the first answer and
   * orders nothing twice. Once a reload shows that send was in fact stored, a
   * further send is a new one and gets an id of its own.
   */
  sendId: string;
  /** Waits for every mark made so far: whether the server, which plans from them, has them all. */
  settled: () => Promise<boolean>;
  /** When any list last went to the cart. */
  lastSent: string | null;
  modality: Modality;
  onModality: (modality: Modality) => void;
  onSent: (result: CartResult) => void;
  /** A send whose outcome is not known to this page: the list and the cart status are asked again. */
  onUnknown: () => void;
  onClose: () => void;
}) {
  const {
    data: plan,
    error,
    reload,
  } = useLoad(
    useCallback(async () => {
      if (!(await settled())) {
        throw new Error(
          "A Have it mark has not been saved yet, so this could order something you have.",
        );
      }
      return api.cartPreview(start, end);
    }, [settled, start, end]),
  );
  const [quantities, setQuantities] = useState<ReadonlyMap<string, number>>(new Map());
  // Lines already sent for these meals that the shopper wants again anyway.
  const [resend, setResend] = useState<ReadonlySet<string>>(new Set());
  // Lines the shopper left out of this send. They stay to buy.
  const [skip, setSkip] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [id, setId] = useState(sendId);
  // The lines of a send whose answer was lost, and the plan as it was then,
  // until a reload says whether it was stored. While that is unknown the id
  // stays, so trying again cannot order twice.
  const [unconfirmed, setUnconfirmed] = useState<{
    keys: string[];
    resent: string[];
    before: CartPlan;
  } | null>(null);

  useEffect(() => {
    if (!unconfirmed || !plan || plan === unconfirmed.before) return;
    const stored =
      unconfirmed.keys.length > 0 &&
      unconfirmed.keys.every((key) => plan.sent.some((line) => line.key === key));
    if (stored) {
      setId(newSendId());
      // What was in it is sent now: neither its ticks nor its hand-set counts
      // may carry into the next send, which would order it again.
      const inIt = new Set([...unconfirmed.keys, ...unconfirmed.resent]);
      setResend((prev) => new Set([...prev].filter((key) => !inIt.has(key))));
      setQuantities((prev) => new Map([...prev].filter(([key]) => !inIt.has(key))));
      setSendError("That send did go through: its lines are under Already sent for these meals.");
    }
    setUnconfirmed(null);
  }, [plan, unconfirmed]);

  function setQuantity(line: CartLine, next: number) {
    setQuantities((prev) => {
      const changed = new Map(prev);
      // Back at the worked-out number is the same as never having changed it.
      if (next === line.quantity) changed.delete(line.key);
      else changed.set(line.key, next);
      return changed;
    });
  }

  function toggleSkip(key: string) {
    setSkip((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleResend(key: string, on: boolean) {
    setResend((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  }

  /**
   * Not routed through `useAction`, which answers only whether a write went
   * through. What came back matters here: the server plans again as it sends,
   * so how many reached the cart is its answer rather than the count on screen.
   */
  async function send() {
    setSending(true);
    setSendError(null);
    try {
      onSent(
        await api.addToCart(start, end, modality, id, {
          quantities: Object.fromEntries(quantities),
          resend: [...resend],
          skip: [...skip],
        }),
      );
    } catch (cause) {
      const failure = sendFailure(
        cause,
        "Check your Kroger cart. Pressing Send again will not order anything twice.",
      );
      setSendError(failure.message);
      setSending(false);
      if (!failure.definite) {
        // The server may have stored it: what is sent now reads as it is, here and on the page.
        if (plan) {
          setUnconfirmed({
            keys: plan.lines.filter((line) => !skip.has(line.key)).map((line) => line.key),
            resent: [...resend],
            before: plan,
          });
        }
        onUnknown();
        reload();
      }
    }
  }

  const sendable = plan !== null && (plan.lines.length > 0 || plan.sent.length > 0);
  const count = plan ? plan.lines.filter((line) => !skip.has(line.key)).length + resend.size : 0;

  return (
    <Dialog
      title="Review and send to cart"
      description={`For meals ${rangeLabel(start, end)}.`}
      {...dialogPresence({ open, onOpenChangeComplete })}
      className="sm:max-w-2xl"
      // Held open while it sends: what went is the one thing that cannot be looked up later.
      onOpenChange={(next) => {
        if (!next && !sending) onClose();
      }}
      footer={
        sendable && (
          <>
            <CollectBy value={modality} onChange={onModality} />
            <Button variant="primary" onClick={send} disabled={sending || count === 0}>
              {sending
                ? "Sending…"
                : count === 0
                  ? "Nothing new to send"
                  : `Send ${itemCount(count)} to Kroger`}
            </Button>
          </>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {sendError && (
          <Alert variant="destructive" className="max-w-none">
            {sendError}
          </Alert>
        )}
        {error && !plan && (
          <LoadFailure inCard what="what to order" message={error} onRetry={reload} showing={false} />
        )}
        {!error && !plan && <p className={NOTE}>Working out what to order…</p>}
        {plan && lastSent && sendable && (
          <p className={NOTE}>
            A list was last sent {formatWhen(new Date(lastSent))}. Sending again adds to that cart
            rather than replacing it.
          </p>
        )}
        {plan && !sendable && (
          <p className={NOTE}>
            Nothing here can be ordered from Kroger yet. Choose a product for these lines and they
            will be ready to send.
          </p>
        )}
        {plan && plan.lines.length > 0 && (
          <ul className={PLAIN_LIST} aria-label="To send">
            {plan.lines.map((line) => (
              <ReviewLine
                key={line.key}
                line={line}
                modality={modality}
                quantity={quantities.get(line.key) ?? line.quantity}
                left={skip.has(line.key)}
                onQuantity={(next) => setQuantity(line, next)}
                onToggleLeft={() => toggleSkip(line.key)}
              />
            ))}
          </ul>
        )}
        {plan && plan.sent.length > 0 && (
          <AlreadySent lines={plan.sent} resend={resend} onToggle={toggleResend} />
        )}
        {plan && <LeftBehind plan={plan} />}
      </div>
    </Dialog>
  );
}

/** One line as it would be ordered: how many, the cook's word for it, and Kroger's. */
function ReviewLine({
  line,
  modality,
  quantity,
  left,
  onQuantity,
  onToggleLeft,
}: {
  line: CartLine;
  modality: Modality;
  quantity: number;
  /** Left out of this send: kept where it is, struck through, with a way back. */
  left: boolean;
  onQuantity: (next: number) => void;
  onToggleLeft: () => void;
}) {
  const unavailable = unavailableNote(line.unavailable, modality);
  return (
    <li
      className={cn(
        RULED,
        "grid grid-cols-[--spacing(32)_minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-x-4 gap-y-2 py-3",
        // A phone reads it top down: the name and its amount with Leave out
        // beside them, then the product, then the stepper under both.
        "first:pt-0 phone:grid-cols-[minmax(0,1fr)_auto]",
      )}
    >
      {/* Held open at the stepper's width on a wide screen, so the names stay
          in one column; on a phone a left-out row has no stepper and no gap. */}
      <span className={cn("phone:order-4 phone:col-span-2", left && "phone:hidden")}>
        {!left && <CartStepper name={line.name} quantity={quantity} onChange={onQuantity} />}
      </span>
      <span
        className={cn(
          "min-w-0 text-sm text-foreground phone:order-1",
          left && "line-through opacity-56",
        )}
      >
        <span className="font-medium wrap-anywhere">{line.name}</span>
        {line.amounts.length > 0 && (
          // The amount the count is meant to cover. "2 × 1 lb, for 1½ lb"
          // can be checked; "2" can only be trusted.
          <span className="block text-xs text-muted-foreground">
            for {line.amounts.join(" + ")}
          </span>
        )}
      </span>
      <span
        className={cn(
          "flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground phone:order-3 phone:col-span-2",
          left && "opacity-56",
        )}
      >
        <ProductImage src={line.image} />
        <span className="min-w-0 wrap-anywhere">
          {line.description}
          {line.size && (
            <>
              {" "}
              · <span className="whitespace-nowrap">{line.size}</span>
            </>
          )}
          {line.issue === "unsized" && (
            // The count is one by default, not worked out, and the stepper is
            // the shopper's to use knowingly.
            <span className="text-warning-text">
              {" "}
              · {unsizedLabel(line.amounts.join(" + "), line.size)}
            </span>
          )}
          {unavailable && !left && <span className="text-warning-text"> · {unavailable}</span>}
        </span>
      </span>
      <button
        type="button"
        className={cn(TEXT_BUTTON, "justify-self-end text-sm phone:order-2")}
        aria-label={`${left ? "Put back" : "Leave out"} ${line.name}`}
        onClick={onToggleLeft}
      >
        {left ? "Put back" : "Leave out"}
      </button>
    </li>
  );
}

/**
 * What already went for these meals, folded away, with a way to send it again
 * on purpose.
 *
 * "Sent", never "in your cart": the cart cannot be read, and the shopper may
 * have taken the thing out again on kroger.com. Leaving these out is the only
 * guard there is against ordering the first send twice, so a second bag is
 * asked for by name.
 */
function AlreadySent({
  lines,
  resend,
  onToggle,
}: {
  lines: CartPlan["sent"];
  resend: ReadonlySet<string>;
  onToggle: (key: string, on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        className={cn(
          "flex min-h-(--control-height-comfortable) w-full items-center justify-between gap-3",
          "rounded-sm text-left text-sm font-medium text-foreground",
          "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
        )}
        onClick={() => setOpen((was) => !was)}
      >
        Already sent for these meals ({lines.length})
        <ChevronDown
          aria-hidden="true"
          className={cn("size-4 shrink-0 transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>
      <div id={listId} hidden={!open} className="flex flex-col gap-2">
        <p className={NOTE}>Left out, unless you tick them:</p>
        <ul className={PLAIN_LIST} aria-label="Already sent">
          {lines.map((line) => (
            <li key={line.key} className={cn(RULED, "flex flex-col py-1.5")}>
              <Checkbox
                label={line.name}
                checked={resend.has(line.key)}
                onCheckedChange={(on) => onToggle(line.key, on)}
              />
              <span className="pl-6 text-xs text-muted-foreground wrap-anywhere">
                {line.quantity}× {line.description} · sent {formatWhen(new Date(line.sent_at))}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/**
 * The lines that cannot go, by name: a count cannot be shopped from. A shelf
 * that is empty this morning is kept apart from a line nothing matched, since
 * "buy it the usual way" is the wrong advice for it.
 */
function LeftBehind({ plan }: { plan: CartPlan }) {
  const names = (empty: boolean) =>
    plan.left_out
      .filter((line) => (line.problem === "out_of_stock") === empty)
      .map((line) => line.name);
  const [emptyShelves, unmatched] = [names(true), names(false)];
  return (
    <>
      {unmatched.length > 0 && (
        <p className={NOTE}>
          Not sent, because nothing at your store is matched to them: {unmatched.join(", ")}. Buy
          these the usual way.
        </p>
      )}
      {emptyShelves.length > 0 && (
        <p className={NOTE}>
          Out of stock at your store today: {emptyShelves.join(", ")}. Kroger may have them back by
          collection, or buy them the usual way.
        </p>
      )}
    </>
  );
}
