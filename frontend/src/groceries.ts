/**
 * What the grocery list says and the order it says it in, worked out from the
 * list and its prices. Plain functions of their inputs, so each rule is tested
 * alone and the page only lays the results out.
 */

import type {
  GroceryItem,
  GroceryList,
  GroceryPricing,
  ItemPrice,
  LineIssue,
  Modality,
} from "./api";
import { addDays, fromISODate, toISODate } from "./dates";
import { offerPrice } from "./price";
import { dayName } from "./recipeDetail";

/** Lines under one heading. */
export type Group = { heading: string; items: GroceryItem[] };

/** Where lines go that have no place in the store: unpriced, or none given. */
export const NO_AISLE = "Kroger gives no aisle";

/** The edge of the store, in the order it is walked, before the numbered aisles. */
const FIRST = ["Produce", "Meat", "Dairy"];

/** Every line of the shop in one list, A to Z: the recipes' lines and the staples to restock. */
export function allLines(list: GroceryList): GroceryItem[] {
  return [...list.items, ...list.pantry_restock].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

/** A line's aisle as Kroger words it, or "" when there is none. */
export const aisleOf = (item: GroceryItem) => item.price?.aisle.trim() ?? "";

/** "PRODUCE TABLE 6", "AISLE 18" and "MEAT" as headings: "Produce", "Aisle 18", "Meat". */
function headingOf(item: GroceryItem): string {
  const aisle = aisleOf(item);
  if (aisle === "") return NO_AISLE;
  // Vegetables and fruit are produce, whichever way Kroger files them.
  if (/^(produce|vegetables?|fruits?)\b/i.test(aisle)) return "Produce";
  if (/^(front-other|rolling fixtures)$/i.test(aisle)) return "Other displays";
  return aisle.charAt(0).toUpperCase() + aisle.slice(1).toLowerCase();
}

/** Which stretch of the walk a heading is on: the edge, the aisles, the rest, nowhere. */
function stretch(heading: string): number {
  if (FIRST.includes(heading)) return 0;
  if (/^Aisle \d/.test(heading)) return 1;
  return heading === NO_AISLE ? 3 : 2;
}

/**
 * The lines grouped in the order the store is walked: Produce, Meat, Dairy, the
 * numbered aisles, then the other departments, and last what has no aisle.
 * Lines keep the order they came in within a group.
 */
export function walk(lines: GroceryItem[]): Group[] {
  const groups = new Map<string, GroceryItem[]>();
  for (const line of lines) {
    const heading = headingOf(line);
    groups.set(heading, [...(groups.get(heading) ?? []), line]);
  }
  return [...groups]
    .map(([heading, items]) => ({ heading, items }))
    .sort(
      (a, b) =>
        stretch(a.heading) - stretch(b.heading) ||
        FIRST.indexOf(a.heading) - FIRST.indexOf(b.heading) ||
        a.heading.localeCompare(b.heading, undefined, { numeric: true }),
    );
}

/** The table inside Produce, which the group's heading folds away: "table 6". */
export function tableOf(aisle: string): string | null {
  return /^produce\s+(table\s+\S+)/i.exec(aisle.trim())?.[1].toLowerCase() ?? null;
}

/** How many lines are still to buy, marked Have it, or covered by a send. */
export function counts(lines: GroceryItem[]): {
  toBuy: number;
  have: number;
  sent: number;
  total: number;
} {
  const of = (status: GroceryItem["status"]) => lines.filter((i) => i.status === status).length;
  return { toBuy: of("to_buy"), have: of("have"), sent: of("sent"), total: lines.length };
}

/**
 * Where each line sits on the page: the aisles hold what is to buy and what
 * was marked Have it during this visit, which stays where it is so it can be
 * unmarked; below, folded, what a send covers and what was already Have it
 * when the list loaded (`folded`, by key).
 */
export function shelves(
  lines: GroceryItem[],
  folded: ReadonlySet<string>,
): { aisles: GroceryItem[]; sent: GroceryItem[]; haveIt: GroceryItem[] } {
  const away = (i: GroceryItem) => i.status === "have" && folded.has(i.key);
  return {
    aisles: lines.filter((i) => (i.status === "to_buy" || i.status === "have") && !away(i)),
    sent: lines.filter((i) => i.status === "sent"),
    haveIt: lines.filter(away),
  };
}

/**
 * What a send says about a line, in a few words: "Sent Sun Dec 20", and for a
 * line only partly covered "1 sent Sun Dec 20, still ½ lb". A send Kroger did
 * not answer says so. Null for a line no send touches.
 */
export function sentLabel(item: GroceryItem): string | null {
  const { sent, still } = item;
  if (!sent) return null;
  const day = dayName(toISODate(new Date(sent.sent_at)));
  const unsure = sent.uncertain ? ", not confirmed" : "";
  return still.length > 0
    ? `${sent.quantity} sent ${day}${unsure}, still ${still.join(" + ")}`
    : `Sent ${day}${unsure}`;
}

/**
 * How much of the list the total covers, and why not all of it: a total that
 * quietly leaves lines out reads exactly like a whole one.
 */
export function coverage(pricing: GroceryPricing, lines: GroceryItem[]): string {
  const { priced, total_lines, store } = pricing;
  const products = total_lines === 1 ? "product" : "products";
  const head =
    priced < total_lines
      ? `${priced} of ${total_lines} ${products} priced`
      : total_lines === 1
        ? "1 product priced"
        : `All ${total_lines} products priced`;
  const issues = lines.filter((i) => i.status === "to_buy").map((i) => i.issue);
  const unmatched = issues.filter((i) => i === "no_match").length;
  const look = issues.filter(
    (i) => i !== null && i !== "no_match" && i !== "out_of_stock",
  ).length;
  return [
    `${head} at ${store.name}`,
    unmatched > 0 && `${unmatched} with no match`,
    look > 0 && `${look} ${look === 1 ? "needs" : "need"} a look`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** What one package costs today, and what it cost before an offer. */
export function shelfPrice(price: ItemPrice): { now: number; was: number | null } {
  const offer = offerPrice(price);
  return offer === null ? { now: price.regular, was: null } : { now: offer, was: price.regular };
}

/** What covering the week costs for a line, or null when it has no price. */
export function lineTotal({ price }: GroceryItem): number | null {
  return price === null ? null : (price.estimated ?? shelfPrice(price).now);
}

/** A product in one line: Kroger's words, the size, and the Produce table it is on. */
export function productLine({ description, size, aisle }: ItemPrice): string {
  const table = tableOf(aisle);
  return [size ? `${description}, ${size}` : description, table].filter(Boolean).join(" · ");
}

/** "a 1 ct product", but "1 package", which is already a thing to set against. */
const against = (size: string) => (/package/i.test(size) ? size : `a ${size} product`);

/** What is wrong with a line, and which of the two places puts it right. */
export type Problem = { label: string; detail: string; fix: "product" | "recipe" };

const RECIPE_PROBLEMS: Partial<Record<LineIssue, Omit<Problem, "fix">>> = {
  amount_in_name: { label: "Check the amount", detail: "The recipe has it in the name." },
  no_amount: { label: "No amount", detail: "The recipe does not say how much." },
  check_line: { label: "Check the line", detail: "The recipe's line needs a look." },
};

/**
 * The one problem a line shows. None on a line marked Have it: there is
 * nothing to buy, so nothing to put right before the shop.
 */
export function problem(item: GroceryItem): Problem | null {
  const { issue, price } = item;
  if (item.status !== "to_buy") return null;
  const recipe = issue && RECIPE_PROBLEMS[issue];
  if (recipe) return { ...recipe, fix: "recipe" };
  if (issue === "no_match") {
    return { label: "No match", detail: "Nothing at this store matched.", fix: "product" };
  }
  if (issue === "unsized") {
    const amount = item.amounts.join(" + ");
    return {
      label: "Can't size",
      detail:
        amount && price?.size
          ? `${amount} against ${against(price.size)}, priced as 1.`
          : "The amount can't be set against the package, priced as 1.",
      fix: "product",
    };
  }
  if (issue === "out_of_stock" || price?.in_stock === false) {
    return { label: "Out of stock", detail: "at this store today.", fix: "product" };
  }
  return null;
}

type Range = { start: string; end: string };

/**
 * The range with one end changed. Where the two would cross, the other end
 * moves to keep the range as long as it was, since a range that ends before it
 * starts is no range. Null for a date not finished: cleared on the way to
 * another, or with only some of its year typed.
 */
export function moveRange(range: Range, change: Partial<Range>): Range | null {
  const next = { ...range, ...change };
  if (next.start < "1000" || next.end < "1000") return null;
  if (next.start <= next.end) return next;
  const days = Math.round(
    (fromISODate(range.end).getTime() - fromISODate(range.start).getTime()) / 86_400_000,
  );
  return change.start
    ? { start: next.start, end: toISODate(addDays(fromISODate(next.start), days)) }
    : { start: toISODate(addDays(fromISODate(next.end), -days)), end: next.end };
}

/**
 * A warning for a product Kroger is known not to offer the way the shopper
 * chose to collect it, or null. Only a warning: the line still goes, and
 * Kroger may not say.
 */
export function unavailableNote(unavailable: readonly Modality[], chosen: Modality): string | null {
  return unavailable.includes(chosen)
    ? `Kroger may not offer this for ${chosen === "DELIVERY" ? "delivery" : "pickup"}`
    : null;
}
