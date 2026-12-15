import { Alert, Button, EmptyState, PageHeader } from "@rudehn/ui";
import { ShoppingBasket } from "lucide-react";
import { Fragment, useCallback, useEffect, useId, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import {
  api,
  RECIPE_ISSUES,
  type CartLine,
  type CartResult,
  type CheaperOption,
  type GroceryItem,
  type GroceryList,
  type GroceryPrices,
  type GroceryPricing,
  type GroceryRecipeUse,
  type GroceryStatus,
  type LeftOut,
  type LineIssue,
  type Modality,
} from "../api";
import { CartStepper } from "../components/CartStepper";
import { InfoMark, NoteMark } from "../components/NoteMark";
import { LoadFailure } from "../components/LoadError";
import { PasteToCart } from "../components/PasteToCart";
import { ProductImage } from "../components/ProductImage";
import { addDays, formatWhen, fromISODate, startOfWeek, toISODate } from "../dates";
import { CART_PROBLEM_LABELS, ISSUE_LABELS, unsizedLabel } from "../issues";
import { recipeIngredientPath } from "../recipeLink";
import { useAction } from "../useAction";
import { useDebounced } from "../useDebounced";
import { errorMessage, useLoad } from "../useLoad";

/**
 * Marks the server has not accepted, by item key.
 *
 * This page is used in a kitchen or an aisle, where the signal can be poor, so
 * a failed mark is expected rather than exceptional. The mark stays on
 * screen: the shopper said they have the thing, and quietly taking that
 * back would be the more damaging lie. Holding the intended state here instead
 * of only in the loaded list also means a later reload cannot silently undo it.
 */
type Unsaved = ReadonlyMap<string, GroceryStatus>;

const itemCount = (n: number) => `${n} item${n === 1 ? "" : "s"}`;

const money = (n: number) => `$${n.toFixed(2)}`;

/**
 * How the list is ordered: by name, or by the aisle the product is in.
 *
 * By aisle turns the list into a route through the store, which is what a
 * list read in an aisle is for. A per-device convenience rather than a
 * setting, so it lives in local storage and every read is guarded: it can
 * be absent, and in some contexts the store itself throws.
 */
type Order = "name" | "aisle";
const ORDER_KEY = "grocery-order";

function storedOrder(): Order {
  try {
    return localStorage.getItem(ORDER_KEY) === "aisle" ? "aisle" : "name";
  } catch {
    return "name";
  }
}

/** Where a line is found, as Kroger words it, or "" when unknown. */
const aisleOf = (item: GroceryItem) => item.price?.aisle ?? "";

/**
 * Lines grouped by aisle, aisles in the order they are walked.
 *
 * Kroger names them "AISLE 18", "PRODUCE", "MEAT"; sorting the names puts the
 * numbered aisles in order and the departments after them, which is near
 * enough a walk. Lines with no aisle - unpriced, or a product Kroger gives
 * no location for - come last, together, under a heading that says so.
 */
function byAisle(items: GroceryItem[]): { aisle: string; items: GroceryItem[] }[] {
  const groups = new Map<string, GroceryItem[]>();
  for (const item of items) {
    const aisle = aisleOf(item);
    groups.set(aisle, [...(groups.get(aisle) ?? []), item]);
  }
  const named = [...groups.keys()].filter(Boolean).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const ordered = named.map((aisle) => ({ aisle, items: groups.get(aisle)! }));
  if (groups.has("")) ordered.push({ aisle: "", items: groups.get("")! });
  return ordered;
}

function withStatus(list: GroceryList, key: string, status: GroceryStatus): GroceryList {
  const set = (item: GroceryItem) => (item.key === key ? { ...item, status } : item);
  return {
    ...list,
    items: list.items.map(set),
    in_pantry: list.in_pantry.map(set),
    pantry_restock: list.pantry_restock.map(set),
  };
}

function applyUnsaved(list: GroceryList | null, unsaved: Unsaved): GroceryList | null {
  if (!list || unsaved.size === 0) return list;
  let applied = list;
  for (const [key, status] of unsaved) applied = withStatus(applied, key, status);
  return applied;
}

/**
 * The list with its prices laid over it.
 *
 * The two arrive separately so the list never waits on Kroger. A line's
 * product-side issue (nothing matched, cannot be sized) comes with the
 * prices and outranks nothing: the recipe-side one the list already carries
 * is the more serious, and the server has already picked the one to show.
 */
function applyPrices(list: GroceryList | null, prices: GroceryPrices | null): GroceryList | null {
  if (!list || !prices) return list;
  const byKey = new Map(prices.lines.map((line) => [line.key, line]));
  const price = (item: GroceryItem): GroceryItem => {
    const line = byKey.get(item.key);
    return line
      ? { ...item, price: line.price, hand_picked: line.hand_picked, issue: line.issue ?? item.issue }
      : item;
  };
  return {
    ...list,
    items: list.items.map(price),
    pantry_restock: list.pantry_restock.map(price),
    pricing: prices.pricing,
  };
}

/** What a line's issue says on screen, with the sizes when they are known. */
function issueLabel(issue: LineIssue, item?: GroceryItem): string {
  return issue === "unsized" && item
    ? unsizedLabel(item.amounts.join(" + "), item.price?.size)
    : ISSUE_LABELS[issue];
}

export default function GroceryPage() {
  const [params, setParams] = useSearchParams();
  const start = params.get("start") ?? toISODate(startOfWeek(new Date()));
  const end = params.get("end") ?? toISODate(addDays(startOfWeek(new Date()), 6));

  const {
    data: loaded,
    setData: setList,
    error,
    reload: reloadList,
  } = useLoad(useCallback(() => api.groceryList(start, end), [start, end]));

  // Fetched after the list, never with it: the list is served from the
  // database alone and shown at once, and the prices fill in when Kroger
  // answers. A failure here is not reported - a list without prices is the
  // ordinary list, and the summary simply stays absent.
  const { data: prices, reload: reloadPrices } = useLoad(
    useCallback(() => api.groceryPrices(start, end), [start, end]),
  );

  // Later still, and on its own: it costs a search a line where the prices
  // cost one lookup for the whole list, so neither waits on it. Advice, so a
  // failure is not reported either - the lines simply carry no $ mark.
  const { data: cheaperOptions, reload: reloadCheaper } = useLoad(
    useCallback(() => api.groceryCheaper(start, end), [start, end]),
  );
  const cheaper = useMemo(
    () => new Map((cheaperOptions ?? []).map((option) => [option.key, option])),
    [cheaperOptions],
  );

  const reload = useCallback(() => {
    reloadList();
    reloadPrices();
    reloadCheaper();
  }, [reloadList, reloadPrices, reloadCheaper]);

  // Asked separately rather than read off list.pricing, which is absent when
  // nothing could be matched - exactly the case where the alternatives are
  // most needed. What matters here is only whether a store is set to choose
  // products at.
  const { data: pricingStatus } = useLoad(useCallback(() => api.pricingStatus(), []));
  const canPrice = Boolean(pricingStatus?.enabled && pricingStatus.store);

  const [unsaved, setUnsaved] = useState<Unsaved>(new Map());
  const [saving, setSaving] = useState(false);
  const [order, setOrder] = useState<Order>(storedOrder);
  const action = useAction();

  useEffect(() => {
    try {
      localStorage.setItem(ORDER_KEY, order);
    } catch {
      // A per-device convenience; nothing is lost if it cannot be kept.
    }
  }, [order]);

  const list = useMemo(
    () => applyUnsaved(applyPrices(loaded, prices), unsaved),
    [loaded, prices, unsaved],
  );

  function setRange(nextStart: string, nextEnd: string) {
    if (nextStart && nextEnd) setParams({ start: nextStart, end: nextEnd });
  }

  function forget(key: string): (prev: Unsaved) => Unsaved {
    return (prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    };
  }

  /** Say what a line is this trip. Optimistic, so the list feels instant. */
  async function mark(item: GroceryItem, status: GroceryStatus) {
    setList((prev) => (prev ? withStatus(prev, item.key, status) : prev));
    try {
      await api.markGroceryItem(item.key, status);
      setUnsaved(forget(item.key));
      reload();
    } catch {
      setUnsaved((prev) => new Map(prev).set(item.key, status));
    }
  }

  /**
   * "Have it": there is enough at home, so it is not bought and not paid for.
   *
   * The one mark a line carries (ADR 14). Its own mark rather than a pantry
   * entry, because it is only true of this week: avocados on the counter now
   * say nothing about next week's list, and a pantry that thought otherwise
   * would quietly set them aside forever.
   */
  function haveIt(item: GroceryItem) {
    return mark(item, item.status === "have" ? "to_buy" : "have");
  }

  /** Send the marks again, for when the signal is back. */
  async function saveUnsaved() {
    setSaving(true);
    const stillUnsaved = new Map<string, GroceryStatus>();
    for (const [key, status] of unsaved) {
      try {
        await api.markGroceryItem(key, status);
      } catch {
        stillUnsaved.set(key, status);
      }
    }
    setUnsaved(stillUnsaved);
    setSaving(false);
    if (stillUnsaved.size === 0) reload();
  }

  /**
   * Move a stocked staple onto the shopping list.
   *
   * Wanting more of something is the same fact as being low on it, which the
   * pantry already records - so this marks the item out of stock rather than
   * inventing a second flag. The row then appears under "to buy", and ticking
   * it off at the shop puts it back in stock the way any other staple does.
   */
  async function buyAnyway(item: GroceryItem) {
    const id = item.pantry_item_id;
    if (id === null) return;
    if (await action.run(() => api.updatePantryItem(id, { in_stock: false }))) reload();
  }

  /**
   * Clear every mark at once.
   *
   * "Have it" is only true of the week it was said in, so it does not
   * outlive the trip.
   */
  async function newTrip() {
    if (await action.run(() => api.newGroceryTrip())) {
      setUnsaved(new Map());
      reload();
    }
  }

  const rangeDays =
    Math.round(
      (fromISODate(end).getTime() - fromISODate(start).getTime()) / 86_400_000,
    ) + 1;
  const empty =
    list &&
    list.items.length === 0 &&
    list.in_pantry.length === 0 &&
    list.pantry_restock.length === 0;

  // Offered only when there is an aisle to order by: a toggle that changes
  // nothing is a puzzle.
  const hasAisles = Boolean(
    list && [...list.items, ...list.pantry_restock].some((item) => aisleOf(item)),
  );
  const grouped = hasAisles && order === "aisle";

  const rows = (items: GroceryItem[]) =>
    items.map((item) => (
      <GroceryRow
        key={item.key}
        item={item}
        cheaper={cheaper.get(item.key)}
        onHaveIt={haveIt}
        canPrice={canPrice}
        onMatched={reload}
      />
    ));

  /** The rows of a section, walked by aisle when asked to. */
  const section = (items: GroceryItem[]) =>
    grouped
      ? byAisle(items).map((group) => (
          <Fragment key={group.aisle || "elsewhere"}>
            <h3 className="aisle-head">{group.aisle || "Elsewhere"}</h3>
            {rows(group.items)}
          </Fragment>
        ))
      : rows(items);

  return (
    <div className="grocery-layout">
      <PageHeader
        className="page-header"
        title="Groceries"
        description={rangeDays > 0 ? `${rangeDays} day${rangeDays === 1 ? "" : "s"} of meals` : undefined}
      />

      <div className="grocery-range">
        {/* The word is its own element so that on a phone, where the two
            fields stack, they can share a left edge instead of each one
            starting wherever its own label happened to end. */}
        <label>
          <span className="range-label">From</span>{" "}
          <input
            type="date"
            value={start}
            onChange={(e) => setRange(e.target.value, end)}
          />
        </label>
        <label>
          <span className="range-label">To</span>{" "}
          <input
            type="date"
            value={end}
            onChange={(e) => setRange(start, e.target.value)}
          />
        </label>
        <span className="spacer" />
        <Button variant="outline" size="sm" onClick={newTrip}>
          Start a new trip
        </Button>
      </div>

      {action.error && (
        <Alert variant="destructive" className="mb-4 max-w-none">
          {action.error}
        </Alert>
      )}

      {unsaved.size > 0 && (
        <Alert
          role="status"
          className="mb-4 max-w-none"
          action={
            <Button variant="outline" size="sm" onClick={saveUnsaved} disabled={saving}>
              {saving ? "Saving…" : "Save now"}
            </Button>
          }
        >
          {unsaved.size} mark{unsaved.size === 1 ? "" : "s"} not saved yet. They are on
          this list but not on your other devices.
        </Alert>
      )}

      {error && (
        <LoadFailure
          what="your grocery list"
          message={error}
          onRetry={reload}
          showing={list !== null}
        />
      )}

      {list?.pricing && <PricingSummary pricing={list.pricing} list={list} />}

      {list && <SendToCart start={start} end={end} list={list} empty={Boolean(empty)} />}

      {!error && empty && (
        <EmptyState
          icon={<ShoppingBasket aria-hidden="true" />}
          title="Nothing to buy"
          description={
            <>
              Plan some meals for this date range, or mark a staple out of stock under{" "}
              <Link to="/ingredients?view=staples">Ingredients</Link>, and what you need will
              show up here.
            </>
          }
        />
      )}

      {list && list.items.length > 0 && (
        <section className="grocery-section">
          <SectionHeading
            title="To buy"
            items={list.items}
            control={
              hasAisles ? (
                <div className="order-toggle" role="group" aria-label="Sort the list">
                  <button
                    type="button"
                    aria-pressed={order === "name"}
                    onClick={() => setOrder("name")}
                  >
                    By name
                  </button>
                  <button
                    type="button"
                    aria-pressed={order === "aisle"}
                    onClick={() => setOrder("aisle")}
                  >
                    By aisle
                  </button>
                </div>
              ) : undefined
            }
          />
          {section(list.items)}
        </section>
      )}

      {list && list.in_pantry.length > 0 && (
        // Folded away, because the answer for these is usually "you have it".
        // Opened when there is nothing to buy, so the page is never just a
        // heading and a number. The count stays visible either way: the point
        // is that nothing is hidden without saying so.
        <details className="grocery-section stocked-section" open={list.items.length === 0}>
          <summary>
            Already in your pantry{" "}
            <span className="count">{itemCount(list.in_pantry.length)}</span>
          </summary>
          <p className="section-note">
            Off the list because the pantry has them. Check the amounts your meals
            need if you are not sure there is enough.
          </p>
          {list.in_pantry.map((item) => (
            <StockedRow key={item.key} item={item} onBuyAnyway={buyAnyway} />
          ))}
        </details>
      )}

      {list && list.pantry_restock.length > 0 && (
        <section className="grocery-section">
          <SectionHeading title="Restock pantry" items={list.pantry_restock} />
          {section(list.pantry_restock)}
        </section>
      )}
    </div>
  );
}

/**
 * A section's heading with what it really holds.
 *
 * Lines marked "have it" stay in place - a row that moves the moment it is
 * tapped cannot be un-tapped - but they are no longer things to buy, so the
 * count does not include them. Saying how many were set aside keeps the
 * heading honest about the rows under it.
 */
function SectionHeading({
  title,
  items,
  control,
}: {
  title: string;
  items: GroceryItem[];
  control?: React.ReactNode;
}) {
  const have = items.filter((item) => item.status === "have").length;
  return (
    <h2>
      {title}{" "}
      <span className="count">
        {itemCount(items.length - have)}
        {have > 0 && ` · ${have} you have`}
      </span>
      {control}
    </h2>
  );
}

/**
 * The estimated total, and how much of the list it covers.
 *
 * Coverage sits next to the number rather than in a footnote. A total that
 * silently leaves out the lines it could not match reads exactly like a
 * complete one, and the difference is only discovered at the till - so it is
 * "est. $12.40 · 9 of 11 priced", never "$12.40".
 */
function PricingSummary({ pricing, list }: { pricing: GroceryPricing; list: GroceryList }) {
  // The shortfall split by cause, in the same words the lines use: what the
  // store could not match, and what the recipes need a look at.
  const lines = [...list.items, ...list.pantry_restock].filter((i) => i.status !== "have");
  const unmatched = lines.filter((i) => i.issue === "no_match").length;
  const needLook = lines.filter(
    (i) => i.issue !== null && i.issue !== "no_match" && i.issue !== "out_of_stock",
  ).length;
  return (
    <div className="pricing-summary">
      <span className="total">est. {money(pricing.total)}</span>
      <span className="coverage">
        {pricing.priced} of {pricing.total_lines} priced
        {unmatched > 0 && ` · ${unmatched} not matched`}
        {needLook > 0 && ` · ${needLook} need a look`}
      </span>
      {pricing.saved > 0 && (
        <span className="saved">{money(pricing.saved)} off with offers</span>
      )}
      <span className="store">{pricing.store.name}</span>
    </div>
  );
}

const KROGER_CART_URL = "https://www.kroger.com/cart";

function krogerSearchUrl(name: string): string {
  return `https://www.kroger.com/search?query=${encodeURIComponent(name)}`;
}

/**
 * Which lines the shopping still covers, as a value that changes when they do.
 *
 * The review below is built by the server from the same marks, so marking
 * something while the review is open would leave it describing a trip that
 * is no longer the one about to be ordered. This is what tells it to look
 * again, and it is the marked keys rather than the whole list because they
 * are the only thing the answer depends on.
 */
function markSignature(list: GroceryList): string {
  return [...list.items, ...list.pantry_restock]
    .filter((item) => item.status !== "to_buy")
    .map((item) => `${item.key}=${item.status}`)
    .sort()
    .join(",");
}

/**
 * Ordering the list from Kroger.
 *
 * Everything here is shaped by one property of Kroger's cart: it can be
 * written and never read. Nothing can be checked afterwards and nothing can be
 * taken back out, so the app cannot offer a "sent" state it has verified, and
 * a mis-send is permanent. What it can do is show exactly what is about to go
 * - products and quantities both - and never send anything without that being
 * on screen first. Hence a review step rather than a button that fires.
 *
 * Absent entirely when the server is not set up for it, rather than present
 * and disabled: a control that can never work is not information, and the
 * settings page is where the setup is explained.
 */
function SendToCart({
  start,
  end,
  list,
  empty,
}: {
  start: string;
  end: string;
  list: GroceryList;
  /** Nothing planned to buy. A pasted list can still be sent. */
  empty: boolean;
}) {
  const { data: status, reload: reloadStatus } = useLoad(
    useCallback(() => api.cartStatus(), []),
  );
  // Which review is open: the week's list, or a pasted one. One at a time,
  // since each ends in its own send button and two would invite pressing
  // the wrong one.
  const [open, setOpen] = useState<"list" | "paste" | null>(null);
  const [sent, setSent] = useState<CartResult | null>(null);

  const signature = markSignature(list);

  if (!status?.configured) return null;

  if (!status.connected) {
    // Only offered against a list: an empty week has nothing to invite
    // ordering, and the settings page is where connecting is explained.
    if (empty) return null;
    return (
      <div className="cart-invite">
        <span>Order this list from Kroger.</span>
        <Link to="/settings">Connect your account</Link>
      </div>
    );
  }

  if (sent) {
    const dismiss = (
      <Button
        variant="outline"
        size="sm"
        onClick={() => {
          setSent(null);
          reloadStatus();
        }}
      >
        Done
      </Button>
    );

    // One live region for the outcome and what is left to buy, said as one
    // message: the Alerts inside give up their own roles, since a region
    // inside another is read twice by some screen readers and not at all by
    // others. Assertive when nothing went, like the Alert it stands in for.
    return (
      <div className="cart-result" role={sent.added === 0 ? "alert" : "status"}>
        {sent.added === 0 ? (
          // The server re-plans as it sends, so a line that has gone since the
          // review can leave this at nothing. Saying "0 items added" would read
          // as a success and leave the shopper waiting at a collection point
          // for an empty order.
          <Alert variant="destructive" role={undefined} className="max-w-none" action={dismiss}>
            Nothing was added to your Kroger cart.
          </Alert>
        ) : (
          <Alert role={undefined} className="max-w-none" action={dismiss}>
            {itemCount(sent.added)} added to your Kroger cart.
            {/* The app cannot read the cart back, so it does not claim to
                know what is in there - it points at the place that does. */}{" "}
            <a href={KROGER_CART_URL} target="_blank" rel="noreferrer">
              Open your cart
            </a>{" "}
            to check it over and pick a time.
          </Alert>
        )}
        {sent.left_out.length > 0 && <StillToAdd lines={sent.left_out} />}
      </div>
    );
  }

  return (
    <section className="cart-section">
      <div className="cart-head">
        <div className="cart-lede">
          <h2>Kroger cart</h2>
          {status.last_sent_at && (
            <p className="section-note">
              A list was last sent {formatWhen(new Date(status.last_sent_at))}. Sending
              again adds to that cart rather than replacing it.
            </p>
          )}
        </div>
        <div className="cart-actions">
          <Button
            variant="outline"
            onClick={() => setOpen((was) => (was === "paste" ? null : "paste"))}
            aria-expanded={open === "paste"}
          >
            {open === "paste" ? "Cancel" : "Paste a list"}
          </Button>
          {!empty && (
            <Button
              variant="outline"
              onClick={() => setOpen((was) => (was === "list" ? null : "list"))}
              aria-expanded={open === "list"}
            >
              {open === "list" ? "Cancel" : "Send to cart"}
            </Button>
          )}
        </div>
      </div>

      {open === "list" && (
        // Keyed on the marks, so marking something while the review is open
        // starts it again rather than leaving it describing a trip that is
        // no longer the one about to be ordered.
        <CartReview
          key={signature}
          start={start}
          end={end}
          onSent={(result) => {
            setOpen(null);
            setSent(result);
          }}
        />
      )}

      {open === "paste" && (
        <PasteToCart
          onSent={(result) => {
            setOpen(null);
            setSent(result);
          }}
        />
      )}
    </section>
  );
}

/**
 * What a send left behind, as the list to finish the order from by hand.
 *
 * The shopper's next stop is kroger.com, adding these one by one, so each
 * carries the amount the meals asked for and a search that finds it there. It
 * stays until they say they are done, rather than fading: it is a list being
 * worked through, not news.
 */
function StillToAdd({ lines }: { lines: LeftOut[] }) {
  const headingId = useId();
  return (
    <section className="still-to-add" aria-labelledby={headingId}>
      <h3 id={headingId}>{lines.length} still to add yourself</h3>
      <ul>
        {lines.map((line) => (
          <li key={line.key}>
            <span className="name">{line.name}</span>
            {line.amounts.length > 0 && (
              <span className="amount">{line.amounts.join(" + ")}</span>
            )}
            <span className={`why ${line.problem}`}>{CART_PROBLEM_LABELS[line.problem]}</span>
            <a href={krogerSearchUrl(line.name)} target="_blank" rel="noreferrer">
              Search Kroger <span className="visually-hidden">for {line.name}</span>
              <span aria-hidden="true">↗</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * What is about to be ordered, and the button that orders it.
 *
 * The quantities are the reason this is a list rather than a count. They come
 * from what the week's meals add up to and are not always one - three bags of
 * flour for a week of bread is right, and is also the kind of thing worth
 * seeing before it is bought rather than after. Each can be changed here: the
 * arithmetic behind it is bounded by what the app knows about an ingredient,
 * and a person reading "1 × 12 ct, for 24 eggs" can do the sum it could not.
 */
function CartReview({
  start,
  end,
  onSent,
}: {
  start: string;
  end: string;
  onSent: (result: CartResult) => void;
}) {
  const {
    data: plan,
    error,
    loading,
    reload,
  } = useLoad(useCallback(() => api.cartPreview(start, end), [start, end]));
  // Delivery first, because it is how this household orders.
  const [modality, setModality] = useState<Modality>("DELIVERY");
  const [quantities, setQuantities] = useState<ReadonlyMap<string, number>>(new Map());
  // Lines already sent this trip that the shopper wants again anyway.
  const [resend, setResend] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  function quantityOf(line: CartLine): number {
    return quantities.get(line.key) ?? line.quantity;
  }

  function setQuantity(line: CartLine, next: number) {
    setQuantities((prev) => {
      const changed = new Map(prev);
      // Back at the worked-out number is the same as never having changed it.
      if (next === line.quantity) changed.delete(line.key);
      else changed.set(line.key, next);
      return changed;
    });
  }

  /**
   * Not routed through `useAction`, which reports a failed write and answers
   * only whether it went through. What came back matters here: the server
   * re-plans as it sends, so how many actually reached the cart is its answer
   * rather than the count on screen.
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

  if (loading) return <p className="list-status">Working out what to order…</p>;
  if (error) {
    return (
      <LoadFailure what="what to order" message={error} onRetry={reload} showing={false} />
    );
  }
  if (!plan) return null;

  const sendingCount = plan.lines.length + resend.size;

  /**
   * What already went, with a way to send it again on purpose.
   *
   * "Sent", never "in your cart": the cart cannot be read, and the shopper
   * may have taken the thing out again on kroger.com. Leaving these out is
   * the only guard there is against ordering the first send twice, so a
   * second bag is asked for by name.
   */
  const alreadySent = plan.sent.length > 0 && (
    <div className="cart-sent">
      <p className="section-note">
        Already sent this trip, so left out unless you tick them:
      </p>
      <ul className="cart-sent-lines">
        {plan.sent.map((line) => (
          <li key={line.key}>
            <label>
              <input
                type="checkbox"
                checked={resend.has(line.key)}
                onChange={(e) => {
                  const next = new Set(resend);
                  if (e.target.checked) next.add(line.key);
                  else next.delete(line.key);
                  setResend(next);
                }}
              />
              <span className="name">{line.name}</span>
            </label>
            <span className="product" title={line.description}>
              {line.quantity}× {line.description} · sent {formatWhen(new Date(line.sent_at))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );

  // A shelf that is empty this morning is not a line nothing matched, and
  // "buy it the usual way" is the wrong advice for it.
  const emptyShelves = plan.left_out
    .filter((line) => line.problem === "out_of_stock")
    .map((line) => line.name);
  const unmatched = plan.left_out
    .filter((line) => line.problem !== "out_of_stock")
    .map((line) => line.name);
  const outOfStock = emptyShelves.length > 0 && (
    <p className="section-note">
      Out of stock at your store today: {emptyShelves.join(", ")}. Kroger may have
      them back by collection, or buy them the usual way.
    </p>
  );

  return (
    <div className="cart-review">
      {sendError && <Alert variant="destructive" className="max-w-none">{sendError}</Alert>}

      {plan.lines.length === 0 && plan.sent.length === 0 ? (
        <>
          <p className="list-status">
            Nothing here can be ordered from Kroger yet. Pick a product for these lines
            from the price beside them, and they will be ready to send.
          </p>
          {outOfStock}
        </>
      ) : (
        <>
          <ul className="cart-lines">
            {plan.lines.map((line) => {
              const quantity = quantityOf(line);
              return (
                <li key={line.key}>
                  <CartStepper
                    name={line.name}
                    quantity={quantity}
                    onChange={(next) => setQuantity(line, next)}
                  />
                  <span className="item-name">
                    <span className="name">{line.name}</span>
                    {line.amounts.length > 0 && (
                      // The amount the count is meant to cover. "2 × 1 lb,
                      // for 1½ lb" can be checked; "2" can only be trusted.
                      <span className="covers">for {line.amounts.join(" + ")}</span>
                    )}
                  </span>
                  <span className="product" title={line.description}>
                    <ProductImage src={line.image} />
                    <span className="product-text">
                      {line.description}
                      {line.size && ` · ${line.size}`}
                      {line.issue === "unsized" && (
                        // The count is one by default, not worked out, and the
                        // stepper is the shopper's to use knowingly.
                        <span className="why"> · {unsizedLabel(line.amounts.join(" + "), line.size)}</span>
                      )}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>

          {alreadySent}

          {unmatched.length > 0 && (
            <p className="section-note">
              Not sent, because nothing at your store is matched to them:{" "}
              {unmatched.join(", ")}. Buy these the usual way.
            </p>
          )}

          {outOfStock}

          <div className="cart-send">
            <label>
              Collect by{" "}
              <select
                value={modality}
                onChange={(e) => setModality(e.target.value as Modality)}
              >
                <option value="DELIVERY">Delivery</option>
                <option value="PICKUP">Pickup</option>
              </select>
            </label>
            <Button variant="primary" onClick={send} disabled={sending || sendingCount === 0}>
              {sending
                ? "Sending…"
                : sendingCount === 0
                  ? "Nothing new to send"
                  : `Send ${itemCount(sendingCount)} to Kroger`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

/**
 * A line's price. Kroger's own description, size and picture, shown as
 * returned. Whether the product was the shopper's own choice is said by the
 * mark beside it (`PickMark`), which cannot go inside this: it is drawn in a
 * button.
 */
function ItemPriceTag({ item }: { item: GroceryItem }) {
  if (!item.price) return null;
  const { regular, promo, description, size, estimated, in_stock } = item.price;
  const onSale = promo !== null;
  const shelf = onSale ? promo : regular;
  const cost = estimated ?? shelf;
  // A line costing more than one package is the interesting case: three
  // pounds of chicken at $4.49 a pound is $13.47, and showing the shelf
  // figure there understates it. Kroger's own price moves down beside the
  // size rather than being replaced, because altering it is not allowed.
  const scaled = Math.abs(cost - shelf) >= 0.005;
  return (
    <span className="priced">
      <span className={`item-price${onSale ? " on-sale" : ""}`}>
        <span className="amount">
          {onSale && !scaled && <s>{money(regular)}</s>} {money(cost)}
        </span>
        <span className="product" title={description}>
          {description}
          {scaled ? ` · ${money(shelf)}${size ? ` / ${size}` : ""}` : size ? ` · ${size}` : ""}
        </span>
        {item.issue && <span className="issue-tag">{issueLabel(item.issue, item)}</span>}
        {!in_stock && !item.issue && <span className="stock-tag">{ISSUE_LABELS.out_of_stock}</span>}
      </span>
      <ProductImage src={item.price.image} />
    </span>
  );
}

/** The (!) for the ingredient's note, beside the name rather than in its label. */
function ItemNote({ item }: { item: GroceryItem }) {
  return item.note ? <NoteMark note={item.note} name={item.name} ingredientKey={item.key} /> : null;
}

/** What the line is: its name and the totals the week's meals add up to. */
function ItemName({ item }: { item: GroceryItem }) {
  return (
    <span className="item-name">
      <span className="name">{item.name}</span>
      {item.amounts.length > 0 && (
        <>
          {" "}
          <span className="amounts">· {item.amounts.join(" + ")}</span>
        </>
      )}
    </span>
  );
}

/**
 * The recipes asking for a line, one entry each.
 *
 * Grouped by recipe id rather than by title: two recipes can share a name, and
 * merging them would send both links to whichever one came first. The ids of
 * every ingredient row this recipe contributed travel with the link, because a
 * recipe can call for the same canonical ingredient more than once - "kosher
 * salt" and "salt" are one grocery line - and the cook wants to see both.
 */
function usedBy(uses: readonly GroceryRecipeUse[]) {
  const byRecipe = new Map<number, { title: string; ingredientIds: number[] }>();
  for (const use of uses) {
    const recipe = byRecipe.get(use.recipe_id);
    if (recipe) recipe.ingredientIds.push(use.ingredient_id);
    else
      byRecipe.set(use.recipe_id, {
        title: use.recipe_title,
        ingredientIds: [use.ingredient_id],
      });
  }
  return [...byRecipe].map(([id, recipe]) => ({ id, ...recipe }));
}

/**
 * "for Curry, Tacos" - each recipe a link to itself, opened on this ingredient.
 *
 * Deliberately not inside the row's label. A label hands clicks on its text to
 * its checkbox, and following one of these is not ticking the item off.
 */
function ItemUses({ item }: { item: GroceryItem }) {
  const recipes = usedBy(item.uses);
  if (recipes.length === 0) return null;
  return (
    <div className="uses">
      for{" "}
      {recipes.map((recipe, i) => (
        <Fragment key={recipe.id}>
          {i > 0 && ", "}
          <Link
            className="use-link"
            to={recipeIngredientPath(recipe.id, recipe.ingredientIds)}
            // The title alone is ambiguous read out of the row: a list of a
            // dozen "Curry" links, each opening the recipe somewhere else. It
            // stays the start of the name so saying "Curry" still picks it.
            aria-label={`${recipe.title}, at ${item.name}`}
          >
            {recipe.title}
          </Link>
        </Fragment>
      ))}
    </div>
  );
}

/**
 * The alternatives for one ingredient, fetched only when asked for.
 *
 * Nothing here is filtered the way the automatic pick is: whoever opened this
 * has already seen that pick and disagreed, so the product they want is quite
 * likely one the matcher ruled out.
 */
/**
 * Where to fix a recipe-side problem: the recipe, opened on the row.
 *
 * The first recipe that uses the line, since a merged line can come from
 * several and one bad row is enough to doubt the total.
 */
function fixLink(item: GroceryItem): string | null {
  const use = item.uses[0];
  return use ? recipeIngredientPath(use.recipe_id, [use.ingredient_id]) : null;
}

function Alternatives({
  item,
  onPick,
  onForget,
}: {
  item: GroceryItem;
  onPick: (productId: string | null) => void;
  onForget: () => void;
}) {
  // Searched for the ingredient's own name until the shopper types something
  // else, which is the way out when that name is one the shop would never use:
  // a misspelling, or a word only the recipe says.
  const own = item.key.split("-").join(" ");
  const [query, setQuery] = useState(own);
  const search = useDebounced(query.trim());
  const { data, error, loading } = useLoad(
    useCallback(
      () => api.matchAlternatives(item.key, search && search !== own ? search : undefined),
      [item.key, search, own],
    ),
  );
  const searchBox = (
    <div className="alternatives-search">
      <input
        aria-label={`Search products for ${item.name}`}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
    </div>
  );

  /**
   * The product in force is always listed, even when this search did not turn
   * it up.
   *
   * Kroger's search is fuzzy and returns a different set for a different
   * limit, so the automatic pick genuinely can be missing from the list of
   * alternatives to itself - black pepper matched whole peppercorns, which a
   * narrower search for the same term does not return. Leaving it out would
   * show a panel where nothing is marked as chosen. It is prepended from what
   * the row already carries rather than fetched again.
   */
  const options = useMemo(() => {
    if (!data || !item.price) return data ?? [];
    const current = item.price;
    return data.some((o) => o.product_id === current.product_id)
      ? data
      : [current, ...data];
  }, [data, item.price]);

  const recipeFix = item.issue && RECIPE_ISSUES.has(item.issue) ? fixLink(item) : null;
  // The product is not the problem here: the recipe row is. Said above the
  // products, and before they have even loaded, with a link to the row.
  const fix = recipeFix && (
    <Link className="alternative fix" to={recipeFix}>
      {issueLabel(item.issue!, item)} · fix the recipe line
    </Link>
  );

  if (loading || error) {
    return (
      <div className="alternatives" role="group" aria-label={`Products for ${item.name}`}>
        {fix}
        {searchBox}
        <p className="alternatives-status">{loading ? "Looking…" : error}</p>
      </div>
    );
  }

  return (
    <div className="alternatives" role="group" aria-label={`Products for ${item.name}`}>
      {fix}
      {searchBox}
      {options.length === 0 && (
        <p className="alternatives-status">Nothing at this store matches that.</p>
      )}
      {options.map((option) => {
        const chosen = option.product_id === item.price?.product_id;
        return (
          <button
            key={option.product_id}
            type="button"
            className={`alternative${chosen ? " chosen" : ""}`}
            aria-pressed={chosen}
            onClick={() => onPick(option.product_id)}
          >
            <span className="product">
              <ProductImage src={option.image} />
              <span className="product-text">
                {option.description}
                {option.size && ` · ${option.size}`}
              </span>
            </span>
            <span className="amount">
              {option.promo !== null && <s>{money(option.regular)}</s>}{" "}
              {money(option.promo ?? option.regular)}
            </span>
          </button>
        );
      })}
      <button type="button" className="alternative skip" onClick={() => onPick(null)}>
        Don&rsquo;t price this
      </button>
      <Link className="alternative skip" to={`/ingredients/${item.key}`}>
        Open {item.name}&rsquo;s page
      </Link>
      {item.hand_picked && (
        // Offered only on a line a person has already decided about. It is
        // also the one way a remembered choice, hand-made or not, gets
        // remade: nothing else ever looks again.
        <button type="button" className="alternative skip" onClick={onForget}>
          Back to the automatic pick
        </button>
      )}
    </div>
  );
}

/**
 * The (!) beside a product the shopper chose by hand.
 *
 * It used to be a "your pick" tag, which read as a job still to do - choose
 * it in the Kroger app - when it is the opposite: the choice is made, and it
 * is what the estimate uses and what goes to the cart. A mark that explains
 * itself on a tap says so without a word on every such row.
 */
function PickMark({ item, onForget }: { item: GroceryItem; onForget: () => void }) {
  return (
    <InfoMark label={`${item.name}: about your choice`}>
      <span className="note-text">
        {item.price
          ? "You chose this product. The estimate uses it and Send to cart orders it, so there is nothing to change in the Kroger app."
          : "You chose not to price this. It is left out of the estimate and not sent to the cart."}
      </span>
      <button type="button" className="note-edit" onClick={onForget}>
        Back to the automatic pick
      </button>
    </InfoMark>
  );
}

/**
 * The $ beside a line whose product the store has for less.
 *
 * The same thing to buy - another brand or size, never another cut - and
 * cheaper for the amount this week's meals need, by enough to be worth a
 * look. Said, never done: switching is the shopper's tap, and it makes the
 * product their pick like any other.
 */
function CheaperMark({
  item,
  option,
  onSwitch,
}: {
  item: GroceryItem;
  option: CheaperOption;
  onSwitch: () => void;
}) {
  const { product } = option;
  return (
    <InfoMark label={`${item.name}: ${money(option.saves)} cheaper`} glyph="$" tone="saving">
      <span className="note-text">Cheaper at your store for this week&rsquo;s amount:</span>
      <span className="cheaper-product">
        <ProductImage src={product.image} />
        <span>
          {product.description}
          {product.size && ` · ${product.size}`}
          <span className="cheaper-cost">
            {money(product.estimated ?? product.promo ?? product.regular)}, saves{" "}
            {money(option.saves)}
          </span>
        </span>
      </span>
      <button type="button" className="note-edit" onClick={onSwitch}>
        Switch to it
      </button>
    </InfoMark>
  );
}

function GroceryRow({
  item,
  cheaper,
  onHaveIt,
  canPrice,
  onMatched,
}: {
  item: GroceryItem;
  /** The same thing for less, when the store has it. */
  cheaper?: CheaperOption;
  onHaveIt: (item: GroceryItem) => void;
  /** Whether a store is set, so there is anything to choose between. */
  canPrice: boolean;
  onMatched: () => void;
}) {
  const [open, setOpen] = useState(false);

  async function pick(productId: string | null) {
    await api.setMatch(item.key, productId);
    setOpen(false);
    onMatched();
  }

  async function forget() {
    await api.forgetMatch(item.key);
    setOpen(false);
    onMatched();
  }

  const have = item.status === "have";
  // Nothing to save on a line not being bought.
  const saving = !have && cheaper && item.price ? cheaper : undefined;

  return (
    <div className="grocery-entry">
      <div className={`grocery-item${have ? " have" : ""}`}>
        <div className="item-text">
          <span className="grocery-name-line">
            <ItemName item={item} />
            <ItemNote item={item} />
          </span>
          <ItemUses item={item} />
        </div>
        {item.from_pantry && <span className="pantry-tag">pantry</span>}
        {have && <span className="have-tag">have it</span>}
        {/* Without a store there is no price column to carry the reason, so
            a recipe-side problem is shown on the row itself. */}
        {!canPrice && item.issue && (
          <span className="issue-tag">{issueLabel(item.issue, item)}</span>
        )}
        <Button
          variant={have ? "secondary" : "outline"}
          size="sm"
          aria-pressed={have}
          onClick={() => onHaveIt(item)}
          aria-label={have ? `${item.name}: need it after all` : `${item.name}: have it already`}
        >
          {have ? "Need it" : "Have it"}
        </Button>
        {canPrice && (
          <div className="price-cell">
            {/* Beside the price rather than in it: the price is a button, and
                a mark is a button of its own. */}
            {(item.hand_picked || saving) && (
              <span className="price-marks">
                {item.hand_picked && <PickMark item={item} onForget={forget} />}
                {saving && (
                  <CheaperMark
                    item={item}
                    option={saving}
                    onSwitch={() => pick(saving.product.product_id)}
                  />
                )}
              </span>
            )}
            <button
              type="button"
              className="price-toggle"
              aria-expanded={open}
              aria-label={
                item.price
                  ? `${item.name}: ${item.price.description}${
                      item.hand_picked ? ", your pick" : ""
                    }. Choose a different product`
                  : item.hand_picked
                    ? `${item.name}: not priced, your choice. Choose a product`
                    : `${item.name}: not priced. Choose a product`
              }
              onClick={() => setOpen((wasOpen) => !wasOpen)}
            >
              {item.price ? (
                <ItemPriceTag item={item} />
              ) : (
                <span className="unmatched">
                  {item.issue
                    ? issueLabel(item.issue, item)
                    : item.hand_picked
                      ? "not priced"
                      : ISSUE_LABELS.no_match}
                </span>
              )}
            </button>
          </div>
        )}
      </div>
      {open && <Alternatives item={item} onPick={pick} onForget={forget} />}
    </div>
  );
}

/**
 * A stocked staple. No checkbox: there is nothing to tick off a trip you are
 * not making, and a checkbox here would read as "buy this" - the opposite of
 * what the row says. The button is the only action, and it says what it does.
 */
function StockedRow({
  item,
  onBuyAnyway,
}: {
  item: GroceryItem;
  onBuyAnyway: (item: GroceryItem) => void;
}) {
  return (
    <div className="grocery-item stocked">
      <div className="item-text">
        <span className="grocery-name-line">
          <ItemName item={item} />
          <ItemNote item={item} />
        </span>
        <ItemUses item={item} />
      </div>
      <Button variant="outline" size="sm" onClick={() => onBuyAnyway(item)}>
        Buy anyway
      </Button>
    </div>
  );
}
