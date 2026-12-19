import { Alert, Button, Checkbox, Dialog, cn } from "@rudehn/ui";
import { useCallback, useState } from "react";

import { api, type CartLine, type CartPlan, type CartResult, type Modality } from "../../api";
import { formatWhen } from "../../dates";
import { rangeLabel } from "../../home";
import { unsizedLabel } from "../../issues";
import { dialogPresence, type DialogPresence } from "../../useDialogData";
import { errorMessage, useLoad } from "../../useLoad";
import { CartStepper } from "../CartStepper";
import { LoadFailure } from "../LoadError";
import { ProductImage } from "../ProductImage";
import { CollectBy } from "./CollectBy";
import { PLAIN_LIST, RULED } from "./styles";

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
  settled,
  lastSent,
  modality,
  onModality,
  onSent,
  onClose,
  open,
  onOpenChangeComplete,
}: DialogPresence & {
  start: string;
  end: string;
  /** Waits for every mark made so far: whether the server, which plans from them, has them all. */
  settled: () => Promise<boolean>;
  /** When any list last went to the cart. */
  lastSent: string | null;
  modality: Modality;
  onModality: (modality: Modality) => void;
  onSent: (result: CartResult) => void;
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
  // Lines already sent this trip that the shopper wants again anyway.
  const [resend, setResend] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  function setQuantity(line: CartLine, next: number) {
    setQuantities((prev) => {
      const changed = new Map(prev);
      // Back at the worked-out number is the same as never having changed it.
      if (next === line.quantity) changed.delete(line.key);
      else changed.set(line.key, next);
      return changed;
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
        await api.addToCart(start, end, modality, Object.fromEntries(quantities), [...resend]),
      );
    } catch (cause) {
      setSendError(errorMessage(cause, "Nothing was sent to your Kroger cart."));
      setSending(false);
    }
  }

  const sendable = plan !== null && (plan.lines.length > 0 || plan.sent.length > 0);
  const count = plan ? plan.lines.length + resend.size : 0;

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
                quantity={quantities.get(line.key) ?? line.quantity}
                onQuantity={(next) => setQuantity(line, next)}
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
  quantity,
  onQuantity,
}: {
  line: CartLine;
  quantity: number;
  onQuantity: (next: number) => void;
}) {
  return (
    <li
      className={cn(
        RULED,
        "grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1.2fr)] items-center gap-x-4 gap-y-2 py-3",
        "first:pt-0 phone:grid-cols-[auto_minmax(0,1fr)]",
      )}
    >
      <CartStepper name={line.name} quantity={quantity} onChange={onQuantity} />
      <span className="min-w-0 text-sm text-foreground">
        <span className="font-medium wrap-anywhere">{line.name}</span>
        {line.amounts.length > 0 && (
          // The amount the count is meant to cover. "2 × 1 lb, for 1½ lb"
          // can be checked; "2" can only be trusted.
          <span className="block text-xs text-muted-foreground">
            for {line.amounts.join(" + ")}
          </span>
        )}
      </span>
      <span className="flex min-w-0 items-center gap-2.5 text-xs text-muted-foreground phone:col-span-2">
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
        </span>
      </span>
    </li>
  );
}

/**
 * What already went, with a way to send it again on purpose.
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
  return (
    <div className="flex flex-col gap-2">
      <p className={NOTE}>Already sent this trip, so left out unless you tick them:</p>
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
