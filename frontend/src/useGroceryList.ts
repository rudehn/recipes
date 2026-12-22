/**
 * One list: the days it is for, its prices, and the marks made on it.
 *
 * Three answers arrive at their own pace and are laid over each other here, so
 * the page reads one list. The list comes from the database alone and is
 * shown at once (ADR 7); its prices follow; what is cheaper, a search a line,
 * comes last. Only the list's failure is reported: without the other two it is
 * the ordinary list.
 */

import { useCallback, useMemo, useRef, useState } from "react";

import {
  api,
  type CheaperOption,
  type GroceryItem,
  type GroceryList,
  type GroceryPrices,
  type MarkStatus,
} from "./api";
import { allLines, counts } from "./groceries";
import type { Range } from "./groceryDates";
import { useAction } from "./useAction";
import { useLoad } from "./useLoad";
import { useLoadFor } from "./useLoadFor";

/**
 * A mark made here, numbered in the order they were made, with the days of the
 * list it was made on. It is sent with them even when the page has moved on to
 * other days by then: a mark belongs to the days it was said for (ADR 15).
 */
type Mark = { status: MarkStatus; seq: number; start: string; end: string };

/**
 * Marks made here that the list as loaded may not have yet, by line and days.
 *
 * The page is used in a kitchen or an aisle, where the signal can be poor, so
 * a failed mark is expected rather than exceptional. It stays on screen: the
 * shopper said they have the thing, and quietly taking that back would be the
 * more damaging lie. Held apart from the loaded list, so no reload can undo it.
 */
type Marks = ReadonlyMap<string, Mark>;

const NONE: Marks = new Map();
const NO_KEYS: ReadonlySet<string> = new Set();

/** One line on one list's days: the same line is a different mark on another week's list. */
const slot = (start: string, end: string, key: string) => `${start}|${end}|${key}`;

/** The marks with one line's set, or taken out for undefined. */
function withMark(marks: Marks, key: string, mark: Mark | undefined): Marks {
  const next = new Map(marks);
  if (mark === undefined) next.delete(key);
  else next.set(key, mark);
  return next;
}

function everyLine(list: GroceryList, change: (item: GroceryItem) => GroceryItem): GroceryList {
  return {
    ...list,
    items: list.items.map(change),
    in_pantry: list.in_pantry.map(change),
    pantry_restock: list.pantry_restock.map(change),
  };
}

/**
 * The list with its prices laid over it. A line's product-side issue comes
 * with the prices and outranks nothing: the recipe-side one the list already
 * carries is the more serious, and the server has picked the one to show.
 */
function withPrices(list: GroceryList, prices: GroceryPrices): GroceryList {
  const byKey = new Map(prices.lines.map((line) => [line.key, line]));
  const priced = everyLine(list, (item) => {
    const line = byKey.get(item.key);
    if (!line) return item;
    const { price, hand_picked } = line;
    return { ...item, price, hand_picked, issue: line.issue ?? item.issue };
  });
  return { ...priced, pricing: prices.pricing };
}

/** A range as one value, so each answer can be held to the range it was asked for. */
const asKey = (start: string, end: string) => `${start}|${end}`;
const ends = (key: string) => key.split("|") as [string, string];

const loadPrices = (key: string) => api.groceryPrices(...ends(key));
const loadCheaper = (key: string) => api.groceryCheaper(...ends(key));
const loadStatus = () => api.pricingStatus();

/** What the other weeks' lists say, for the header's switch. Absent where there is no word. */
export interface WeekCounts {
  thisWeek: number | null;
  nextWeek: number | null;
}

/** A week that needs no list of its own: it is the one on screen, or none was asked for. */
const SKIP = "skip";

const toBuyCount = (list: GroceryList) => counts(allLines(list)).toBuy;

const loadQuietly = (key: string) =>
  key === SKIP ? Promise.resolve(null) : api.groceryList(...ends(key));

/**
 * The list for `start` to `end`. Given `weeks`, it also loads each of those
 * lists that is not the one on screen, quietly: they only give the header's
 * switch its counts, so a failure leaves a count out and says nothing.
 */
export function useGroceryList(start: string, end: string, weeks?: { thisWeek: Range; nextWeek: Range }) {
  const key = asKey(start, end);
  // How many marks have been made, and how many the server has answered for.
  const made = useRef(0);
  const answered = useRef(0);
  // A list knows every mark the server had taken when it was asked for, and is
  // believed over those: another phone may have changed the line since.
  const loadList = useCallback(async (key: string) => {
    const knows = answered.current;
    return { knows, list: await api.groceryList(...ends(key)) };
  }, []);
  const { data: loaded, error, reload: reloadList } = useLoadFor(key, loadList);
  const { data: prices, loading: pricing, reload: reloadPrices } = useLoadFor(key, loadPrices);
  const cheaperLoad = useLoadFor(key, loadCheaper);
  const { data: cheaperOptions, reload: reloadCheaper } = cheaperLoad;

  // Asked separately rather than read off the prices, which are absent when
  // nothing could be matched: exactly when choosing a product matters most.
  const { data: status } = useLoad(loadStatus);
  const canPrice = Boolean(status?.enabled && status.store);

  const otherKey = (week: Range | undefined) =>
    week && asKey(week.start, week.end) !== key ? asKey(week.start, week.end) : SKIP;
  const { data: thisWeekList, reload: reloadThisWeek } = useLoadFor(
    otherKey(weeks?.thisWeek),
    loadQuietly,
  );
  const { data: nextWeekList, reload: reloadNextWeek } = useLoadFor(
    otherKey(weeks?.nextWeek),
    loadQuietly,
  );

  const [marks, setMarks] = useState<Marks>(NONE);
  const [refused, showRefused] = useState<Marks>(NONE);
  // The same marks for code that runs on after a render, which sends them again.
  const refusedNow = useRef<Marks>(NONE);
  const setRefused = useCallback((change: (marks: Marks) => Marks) => {
    refusedNow.current = change(refusedNow.current);
    showRefused(refusedNow.current);
  }, []);
  const [saving, setSaving] = useState(false);
  const action = useAction();

  const reload = useCallback(() => {
    reloadList();
    reloadPrices();
    reloadCheaper();
    reloadThisWeek();
    reloadNextWeek();
  }, [reloadList, reloadPrices, reloadCheaper, reloadThisWeek, reloadNextWeek]);

  const list = useMemo(() => {
    if (!loaded) return null;
    const priced = prices ? withPrices(loaded.list, prices) : loaded.list;
    return everyLine(priced, (item) => {
      // Only this list's own marks: another week's say nothing about these days.
      const id = slot(start, end, item.key);
      const mark = marks.get(id);
      const news = mark && (refused.has(id) || mark.seq > loaded.knows);
      return news ? { ...item, status: mark.status } : item;
    });
  }, [loaded, prices, marks, refused, start, end]);

  // The lines marked Have it when each list first loaded stay folded away for
  // the visit; a line marked since is the shopper's own and stays where it is.
  // Set while rendering, so the first paint is already folded.
  const [foldedBy, setFoldedBy] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  if (loaded && !foldedBy.has(key)) {
    const have = allLines(loaded.list).filter((item) => item.status === "have");
    setFoldedBy(new Map(foldedBy).set(key, new Set(have.map((item) => item.key))));
  }
  const folded = foldedBy.get(key) ?? NO_KEYS;

  const weekCounts = useMemo<WeekCounts | null>(() => {
    if (!weeks) return null;
    const count = (week: Range, other: GroceryList | null) =>
      asKey(week.start, week.end) === key
        ? list && toBuyCount(list)
        : other && toBuyCount(other);
    return {
      thisWeek: count(weeks.thisWeek, thisWeekList),
      nextWeek: count(weeks.nextWeek, nextWeekList),
    };
  }, [weeks, key, list, thisWeekList, nextWeekList]);

  // Marks go to the server one after another: two on one line, sent together,
  // could land in either order and leave it holding the one taken back.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(new Map<string, number>());

  const send = useCallback(
    (itemKey: string, status: MarkStatus, days: Range): Promise<boolean> => {
      const mark: Mark = { status, seq: ++made.current, ...days };
      const id = slot(days.start, days.end, itemKey);
      latest.current.set(id, mark.seq);
      setMarks((prev) => withMark(prev, id, mark));
      const sent = queue.current.then(async () => {
        try {
          await api.markGroceryItem(itemKey, status, mark.start, mark.end);
          setRefused((prev) => withMark(prev, id, undefined));
          return true;
        } catch {
          // Not one the line has been marked again since: that mark is still to go.
          if (latest.current.get(id) === mark.seq) {
            setRefused((prev) => withMark(prev, id, mark));
          }
          return false;
        } finally {
          answered.current = mark.seq;
        }
      });
      queue.current = sent;
      return sent;
    },
    [setRefused],
  );

  /**
   * Send the refused marks again, leaving out any line marked again since.
   * Answers whether the server now has every mark made here.
   */
  const resend = useCallback(async (): Promise<boolean> => {
    await queue.current;
    for (const [id, mark] of refusedNow.current) {
      // The days it was made for, not the ones on screen now.
      const itemKey = id.slice(`${mark.start}|${mark.end}|`.length);
      if (latest.current.get(id) === mark.seq) await send(itemKey, mark.status, mark);
    }
    await queue.current;
    return refusedNow.current.size === 0;
  }, [send]);

  /**
   * Resolves once every mark made so far has been answered for, with the
   * refused ones tried again: whether the server has them all. What it plans
   * from its own marks is wrong until it does.
   */
  const settled = useCallback(async (): Promise<boolean> => {
    await queue.current;
    if (refusedNow.current.size === 0) return true;
    const all = await resend();
    if (all) reload();
    return all;
  }, [resend, reload]);

  /** Say what a line is on these days. On screen at once, so the list feels instant. */
  async function mark(item: GroceryItem, next: MarkStatus) {
    // The shopper's own now: it stays where it is until the page is opened again.
    setFoldedBy((prev) => {
      const held = prev.get(key);
      if (!held?.has(item.key)) return prev;
      const rest = new Set(held);
      rest.delete(item.key);
      return new Map(prev).set(key, rest);
    });
    if (await send(item.key, next, { start, end })) reload();
  }

  /** Send the refused marks again, for when the signal is back. */
  async function saveUnsaved() {
    setSaving(true);
    const all = await resend();
    setSaving(false);
    if (all) reload();
  }

  /**
   * Put a staple that is in stock on the list. Wanting more of something is the
   * same fact as being low on it, so it goes out of stock and no second flag is made.
   */
  async function needIt(item: GroceryItem) {
    const id = item.pantry_item_id;
    if (id === null) return;
    if (await action.run(() => api.updatePantryItem(id, { in_stock: false }))) {
      setMarks((prev) => withMark(prev, slot(start, end, item.key), undefined));
      setRefused((prev) => withMark(prev, slot(start, end, item.key), undefined));
      reload();
    }
  }

  /**
   * Say that what a send put in the cart did, or did not, arrive. A line that
   * did not is to buy again, and a staple it put back in stock is out of stock
   * again. Answers whether it went through.
   */
  async function receive(item: GroceryItem, received: boolean): Promise<boolean> {
    const ids = item.sent?.line_ids ?? [];
    const done = await action.run(() => api.linesReceived(ids, received));
    if (done) reload();
    return done;
  }

  /** Choose a line's product; null for none, undefined for the automatic pick again. */
  async function setProduct(item: GroceryItem, productId: string | null | undefined) {
    const chosen = await action.run(() =>
      productId === undefined
        ? api.forgetMatch(item.key)
        : api.setMatch(item.key, productId),
    );
    if (chosen) reload();
  }

  const cheaper = useMemo(
    () => new Map<string, CheaperOption>((cheaperOptions ?? []).map((o) => [o.key, o])),
    [cheaperOptions],
  );

  return {
    list,
    error,
    canPrice,
    /** A store is set and its prices for this range have not come yet. */
    pricesPending: canPrice && prices === null && pricing,
    cheaper,
    cheaperPending: cheaperOptions === null && cheaperLoad.loading,
    cheaperError: cheaperOptions === null ? cheaperLoad.error : null,
    reloadCheaper,
    /** How many marks made on this list are on this screen and nowhere else. */
    unsaved: [...refused.values()].filter((m) => m.start === start && m.end === end).length,
    /** To-buy lines in this week's list and next week's; null while unknown. */
    weekCounts,
    /** The lines marked Have it when this list loaded, which the page folds away. */
    folded,
    saving,
    mark,
    saveUnsaved,
    needIt,
    receive,
    setProduct,
    settled,
    reload,
    actionError: action.error,
    clearActionError: action.clear,
  };
}

export type GroceryListState = ReturnType<typeof useGroceryList>;
