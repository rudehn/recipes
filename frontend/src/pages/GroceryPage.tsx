import { Alert, Button, EmptyState, cn } from "@rudehn/ui";
import {
  ArrowDownAZ,
  CalendarDays,
  ClipboardList,
  Route,
  ShoppingBasket,
  ShoppingCart,
  Tag,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { api, type CartResult, type GroceryItem, type Modality } from "../api";
import { CartOutcome } from "../components/groceries/CartOutcome";
import { CartReview } from "../components/groceries/CartReview";
import { ChangeDates } from "../components/groceries/ChangeDates";
import { CheaperDialog } from "../components/groceries/CheaperDialog";
import { EstimateCard } from "../components/groceries/EstimateCard";
import { GroceryGroups } from "../components/groceries/GroceryGroups";
import { ProblemNote } from "../components/groceries/GroceryLine";
import {
  PhoneHeader,
  WideHeader,
  type Order,
  type Tool,
  type Week,
} from "../components/groceries/ListHeader";
import { ReviewBar, ReviewBarSpace } from "../components/groceries/ReviewBar";
import { StaplesCard } from "../components/groceries/StaplesCard";
import { haveItId } from "../components/groceries/styles";
import { Toast, type ToastMessage } from "../components/groceries/Toast";
import { ToolList } from "../components/groceries/ToolList";
import { UncertainSends } from "../components/groceries/UncertainSends";
import { Uses } from "../components/groceries/Uses";
import { LoadFailure } from "../components/LoadError";
import { PasteToCart } from "../components/PasteToCart";
import { ProductPickerModal } from "../components/ProductPicker";
import { aisleOf, allLines, counts, problem, shelves, walk } from "../groceries";
import { weekRanges } from "../groceryDates";
import { PHONE, WEEK_GRID, below } from "../layout";
import { newSendId } from "../sendId";
import { useAction } from "../useAction";
import { useDialogData } from "../useDialogData";
import { useGroceryList } from "../useGroceryList";
import { useLoad } from "../useLoad";
import { useMediaQuery } from "../useMediaQuery";
import { useOpeningRange } from "../useOpeningRange";
import { useToday } from "../useToday";

/**
 * How the list is ordered, kept per device once it has been chosen. Guarded,
 * since storage can be absent and in some contexts throws. Not the old
 * "grocery-order", which was written on every visit whether chosen or not.
 */
const ORDER_KEY = "grocery-sort";

function storedOrder(): Order {
  try {
    return localStorage.getItem(ORDER_KEY) === "name" ? "name" : "aisle";
  } catch {
    return "aisle";
  }
}

function storeOrder(order: Order) {
  try {
    localStorage.setItem(ORDER_KEY, order);
  } catch {
    // A per-device convenience; nothing is lost if it cannot be kept.
  }
}

const loadCart = () => api.cartStatus();

/** What is open over the page, beside the review and the choice of a product. */
type Open = "paste" | "cheaper" | "dates" | null;

/**
 * The grocery list, first on its page and in the order the store is walked,
 * with what it costs and the way to the Kroger cart beside it. On a phone it
 * is laid out for the aisle: how much is left, then compact lines.
 *
 * With no days in the link it first settles which week to open on, once and
 * by replacing the address, so the back button does not return to a page that
 * only chooses and the page never shows one list and then another.
 */
export default function GroceryPage() {
  const [params, setParams] = useSearchParams();
  const today = useToday();
  const dated = params.has("start") || params.has("end");
  const opening = useOpeningRange(today, dated);
  const week = weekRanges(today).thisWeek;
  // Links that already carry dates are obeyed, whatever week they are.
  const range = dated
    ? { start: params.get("start") ?? week.start, end: params.get("end") ?? week.end }
    : opening;

  useEffect(() => {
    if (!dated && opening) setParams({ start: opening.start, end: opening.end }, { replace: true });
  }, [dated, opening, setParams]);

  if (!range) {
    return (
      <div className="font-sans tracking-normal">
        <h1 className="m-0 mb-4 font-sans text-3xl font-semibold tracking-normal text-foreground phone:text-2xl">
          Groceries
        </h1>
        <p className="m-0 text-sm text-muted-foreground">Loading…</p>
      </div>
    );
  }
  return (
    <GroceryView
      {...range}
      today={today}
      onRange={(start, end) => setParams({ start, end })}
    />
  );
}

function GroceryView({
  start,
  end,
  today,
  onRange,
}: {
  start: string;
  end: string;
  today: string;
  onRange: (start: string, end: string) => void;
}) {
  const weeks = useMemo(() => weekRanges(today), [today]);
  const groceries = useGroceryList(start, end, weeks);
  const { list, canPrice, cheaper } = groceries;
  const { data: cart, reload: reloadCart } = useLoad(loadCart);
  const answering = useAction();
  const [answeringId, setAnsweringId] = useState<string | null>(null);

  const phone = useMediaQuery(below(PHONE));
  const stacked = useMediaQuery(below(WEEK_GRID));

  const [order, setOrder] = useState<Order>(storedOrder);
  const [open, setOpen] = useState<Open>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [sent, setSent] = useState<CartResult | null>(null);
  // The send this page just made that Kroger did not answer: its question is
  // asked in place of an outcome of its own.
  const [unanswered, setUnanswered] = useState<string | null>(null);
  // Delivery first, because it is how this household orders.
  const [modality, setModality] = useState<Modality>("DELIVERY");
  const [picking, setPicking] = useState<GroceryItem | null>(null);
  const { data: pickingShown, dialog: pickerDialog } = useDialogData(picking);
  // The dates the review was opened for, and kept for as long as it is open. A
  // press of Back under it changes the list, never what its button sends. Its
  // send id is made once here, so the same send tried again is the same send.
  const [review, setReview] = useState<{ start: string; end: string; sendId: string } | null>(
    null,
  );
  const { data: reviewing, dialog: reviewDialog } = useDialogData(review);
  const { data: dating, dialog: datesDialog } = useDialogData(open === "dates");
  const { data: pasting, dialog: pasteDialog } = useDialogData(open === "paste");

  const close = useCallback(() => setOpen(null), []);
  const clearToast = useCallback(() => setToast(null), []);

  // The review's button goes with the review, so the focus goes to what it did.
  const outcome = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (sent) outcome.current?.focus();
  }, [sent]);

  const lines = useMemo(() => (list ? allLines(list) : []), [list]);
  const { aisles, sent: sentLines, haveIt } = useMemo(
    () => shelves(lines, groceries.folded),
    [lines, groceries.folded],
  );
  // Offered only when there is an aisle to order by, which is once a price has come.
  const hasAisles = lines.some((line) => aisleOf(line) !== "");
  const groups = useMemo(() => {
    if (aisles.length === 0) return [];
    return hasAisles && order === "aisle" ? walk(aisles) : [{ heading: null, items: aisles }];
  }, [aisles, hasAisles, order]);
  const folded = [
    { heading: "Sent to Kroger", items: sentLines },
    { heading: "Have it", items: haveIt },
  ];

  function chooseOrder(next: Order) {
    setOrder(next);
    storeOrder(next);
  }

  function changeRange(nextStart: string, nextEnd: string) {
    if (nextStart === start && nextEnd === end) return;
    onRange(nextStart, nextEnd);
  }

  const showing: Week =
    start === weeks.thisWeek.start && end === weeks.thisWeek.end
      ? "this"
      : start === weeks.nextWeek.start && end === weeks.nextWeek.end
        ? "next"
        : "";

  function chooseWeek(next: "this" | "next") {
    const { start: from, end: to } = next === "this" ? weeks.thisWeek : weeks.nextWeek;
    changeRange(from, to);
  }

  function markHaveIt(item: GroceryItem) {
    if (item.status === "have") {
      setToast(null);
      void groceries.mark(item, "to_buy");
      return;
    }
    void groceries.mark(item, "have");
    setToast((last) => ({
      id: (last?.id ?? 0) + 1,
      text: `Marked ${item.name} Have it`,
      onUndo: () => {
        setToast(null);
        void groceries.mark(item, "to_buy");
        // Undo goes with its message, so the focus goes back to the line.
        document.getElementById(haveItId(item.key))?.focus();
      },
    }));
  }

  function openCheaper() {
    // It says there when a switch fails, so nothing from before it is left to say.
    groceries.clearActionError();
    setOpen("cheaper");
  }

  const { reload: reloadList } = groceries;
  /** After any send, whatever its outcome: what is sent leaves "to buy" at once. */
  const refresh = useCallback(() => {
    reloadList();
    reloadCart();
  }, [reloadList, reloadCart]);

  function onSent(result: CartResult) {
    setOpen(null);
    setReview(null);
    if (result.outcome === "uncertain" && result.send_id !== null) {
      // Said once, as the question "did they arrive?", which also holds the
      // way to the cart and the focus. A pasted list is stored nowhere, so it
      // has no such question and keeps its own message.
      setSent(null);
      setUnanswered(result.send_id);
    } else {
      setSent(result);
    }
    refresh();
  }

  function openReview() {
    setReview({ start, end, sendId: newSendId() });
  }

  async function notReceived(item: GroceryItem) {
    if (!(await groceries.receive(item, false))) return;
    setToast((last) => ({
      id: (last?.id ?? 0) + 1,
      text: `${item.name} is to buy again`,
      onUndo: () => {
        setToast(null);
        void groceries.receive(item, true);
      },
    }));
  }

  async function answer(id: string, arrived: boolean) {
    setAnsweringId(id);
    const done = await answering.run(() => api.sendArrived(id, arrived));
    setAnsweringId(null);
    if (done) {
      if (id === unanswered) setUnanswered(null);
      refresh();
    }
  }

  const connected = Boolean(cart?.configured && cart.connected);
  const tally = counts(lines);
  // On a phone the review has its own button above the tab bar.
  const reviewBar = phone && connected && tally.toBuy > 0;
  const tools: Tool[] = [
    ...(stacked && !phone && connected && lines.length > 0
      ? [{ icon: ShoppingCart, label: "Review and send to cart", onSelect: openReview }]
      : []),
    ...(phone && hasAisles
      ? [
          order === "aisle"
            ? { icon: ArrowDownAZ, label: "Sort A to Z", onSelect: () => chooseOrder("name") }
            : { icon: Route, label: "Sort by aisle", onSelect: () => chooseOrder("aisle") },
        ]
      : []),
    ...(phone
      ? [{ icon: CalendarDays, label: "Change dates", onSelect: () => setOpen("dates") }]
      : []),
    ...(canPrice && lines.length > 0
      ? [{ icon: Tag, label: "Find cheaper products", onSelect: openCheaper }]
      : []),
    ...(connected
      ? [{ icon: ClipboardList, label: "Paste a list for the cart", onSelect: () => setOpen("paste") }]
      : []),
  ];

  const header = {
    start,
    end,
    counts: list && tally,
    tools: stacked ? tools : null,
    week: showing,
    weekCounts: groceries.weekCounts,
    onWeek: chooseWeek,
  };
  const empty = list !== null && lines.length === 0 && list.in_pantry.length === 0;
  // As the list has it now: a product chosen a moment ago, or a mark just made.
  const pickingLine =
    pickingShown && (lines.find((line) => line.key === pickingShown.key) ?? pickingShown);
  const pickingProblem = pickingLine && problem(pickingLine);

  return (
    // The app's face for all of it, over the old page font the body still sets.
    <div className="font-sans tracking-normal">
      {phone ? (
        <PhoneHeader {...header} />
      ) : (
        <WideHeader
          {...header}
          order={hasAisles ? order : null}
          onOrder={chooseOrder}
          onChangeDates={() => setOpen("dates")}
        />
      )}

      {groceries.actionError && (
        <Alert variant="destructive" className="mb-4 max-w-none phone:mt-4">
          {groceries.actionError}
        </Alert>
      )}

      {groceries.unsaved > 0 && (
        <Alert
          role="status"
          className="mb-4 max-w-none phone:mt-4"
          action={
            <Button variant="outline" size="sm" onClick={groceries.saveUnsaved} disabled={groceries.saving}>
              {groceries.saving ? "Saving…" : "Save now"}
            </Button>
          }
        >
          {groceries.unsaved === 1
            ? "1 mark not saved yet. It is on this list but not on your other devices."
            : `${groceries.unsaved} marks not saved yet. They are on this list but not on your other devices.`}
        </Alert>
      )}

      {answering.error && (
        <Alert variant="destructive" className="mb-4 max-w-none phone:mt-4">
          {answering.error}
        </Alert>
      )}

      {cart && cart.uncertain.length > 0 && (
        <UncertainSends
          sends={cart.uncertain}
          busy={answeringId}
          fresh={unanswered}
          onAnswer={answer}
        />
      )}

      {groceries.error && (
        <LoadFailure
          what="your grocery list"
          message={groceries.error}
          onRetry={groceries.reload}
          showing={list !== null}
          className="mb-4 phone:mt-4"
        />
      )}

      {sent && <CartOutcome ref={outcome} result={sent} onDone={() => setSent(null)} />}

      {list === null && !groceries.error && (
        <p className="m-0 text-sm text-muted-foreground phone:mt-4">Loading…</p>
      )}

      <div
        className={cn(
          "grid items-start gap-5",
          stacked ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_--spacing(75)]",
        )}
      >
        <div className="min-w-0">
          {empty && (
            <EmptyState
              icon={<ShoppingBasket aria-hidden="true" />}
              title="Nothing to buy"
              description={
                <>
                  Plan some meals for these days, or set a staple out of stock under{" "}
                  <Link to="/ingredients?view=staples">Ingredients</Link>, and what you need will show up here.
                </>
              }
            />
          )}
          {list && !empty && lines.length === 0 && (
            <p className="m-0 text-base text-foreground phone:mt-4">
              Nothing to buy: the staples in stock cover it.
            </p>
          )}
          {lines.length > 0 && aisles.length === 0 && (
            <p className="m-0 mb-4 text-base text-foreground phone:mt-4">
              Nothing left to buy: the rest is sent or marked Have it.
            </p>
          )}
          {lines.length > 0 && (
            <GroceryGroups
              groups={groups}
              folded={folded}
              cheaper={cheaper}
              canPrice={canPrice}
              pending={groceries.pricesPending}
              phone={phone}
              onHaveIt={markHaveIt}
              onNotReceived={notReceived}
              onChoose={setPicking}
              onProduct={groceries.setProduct}
            />
          )}
        </div>

        {list && (
          <aside className="flex min-w-0 flex-col gap-5" aria-label="About this shop">
            <EstimateCard
              pricing={list.pricing}
              pending={groceries.pricesPending && lines.length > 0}
              lines={lines}
              cart={cart}
              sentAt={list.sent_at}
              modality={modality}
              onModality={setModality}
              onReview={openReview}
              reviewBar={reviewBar}
            />
            {list.in_pantry.length > 0 && (
              <StaplesCard
                items={list.in_pantry}
                startOpen={lines.length === 0}
                onNeedIt={groceries.needIt}
              />
            )}
            {!stacked && <ToolList tools={tools} />}
          </aside>
        )}
      </div>

      {reviewBar && <ReviewBarSpace />}
      {reviewBar && <ReviewBar count={tally.toBuy} onReview={openReview} />}
      <Toast message={toast} onDone={clearToast} lifted={reviewBar} />

      {reviewing && (
        <CartReview
          {...reviewDialog}
          {...reviewing}
          settled={groceries.settled}
          lastSent={cart?.last_sent_at ?? null}
          modality={modality}
          onModality={setModality}
          onSent={onSent}
          onUnknown={refresh}
          onClose={() => setReview(null)}
        />
      )}
      {pasting && (
        <PasteToCart
          {...pasteDialog}
          modality={modality}
          onModality={setModality}
          onSent={onSent}
          onUnknown={refresh}
          onClose={close}
        />
      )}
      <CheaperDialog
        open={open === "cheaper"}
        onClose={close}
        lines={lines}
        cheaper={cheaper}
        pending={groceries.cheaperPending}
        error={groceries.cheaperError}
        onRetry={groceries.reloadCheaper}
        failed={groceries.actionError}
        onSwitch={groceries.setProduct}
      />
      {dating && (
        <ChangeDates
          {...datesDialog}
          start={start}
          end={end}
          thisWeek={weeks.thisWeek}
          onChange={changeRange}
          onClose={close}
        />
      )}
      {pickingLine && (
        <ProductPickerModal
          {...pickerDialog}
          line={{ ...pickingLine, product: pickingLine.price }}
          ingredientKey={pickingLine.key}
          intro={
            <div className="mb-3 flex flex-col gap-1">
              <Uses item={pickingLine} all />
              {pickingLine.hand_picked && (
                <p className="m-0 text-xs text-muted-foreground">
                  {pickingLine.price
                    ? "You chose this product. The estimate uses it, and the cart review sends it."
                    : "You chose not to price this. It is left out of the estimate and the cart."}
                </p>
              )}
              {pickingProblem && <ProblemNote item={pickingLine} found={pickingProblem} />}
            </div>
          }
          onPick={(productId) => {
            setPicking(null);
            void groceries.setProduct(pickingLine, productId);
          }}
          onForget={() => {
            setPicking(null);
            void groceries.setProduct(pickingLine, undefined);
          }}
          onClose={() => setPicking(null)}
        />
      )}
    </div>
  );
}
