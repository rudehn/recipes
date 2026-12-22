import { describe, expect, it } from "vitest";

import type { GroceryItem, GroceryPricing, LineIssue } from "./api";
import {
  allLines,
  counts,
  coverage,
  lineTotal,
  moveRange,
  problem,
  productLine,
  sentLabel,
  shelves,
  shelfPrice,
  tableOf,
  unavailableNote,
  walk,
} from "./groceries";
import { groceryItem, groceryList, itemPrice, riverside, sentInfo, sentItem } from "./test/fixtures";

const at = (name: string, aisle: string | null, rest: Partial<GroceryItem> = {}) =>
  groceryItem({ key: name, name, price: aisle === null ? null : itemPrice({ aisle }), ...rest });

const names = (items: GroceryItem[]) => items.map((i) => i.name);

describe("allLines", () => {
  it("is the recipes' lines and the staples to restock in one list, A to Z", () => {
    const list = groceryList({
      items: [at("onion", null), at("Bacon", null)],
      pantry_restock: [at("cumin", null)],
      in_pantry: [at("salt", null)],
    });
    expect(names(allLines(list))).toEqual(["Bacon", "cumin", "onion"]);
  });
});

describe("walk", () => {
  it("goes round the edge, then up the aisles, then the other departments", () => {
    const groups = walk([
      at("fish sauce", "AISLE 16"),
      at("sour cream", "DAIRY"),
      at("limes", "PRODUCE TABLE 3"),
      at("ground chicken", ""),
      at("mayo", "AISLE 4"),
      at("buns", "BAKERY"),
      at("bacon", "MEAT"),
      at("carrots", "PRODUCE"),
      at("saffron", null),
    ]);
    expect(groups.map((g) => [g.heading, names(g.items)])).toEqual([
      ["Produce", ["limes", "carrots"]],
      ["Meat", ["bacon"]],
      ["Dairy", ["sour cream"]],
      ["Aisle 4", ["mayo"]],
      ["Aisle 16", ["fish sauce"]],
      ["Bakery", ["buns"]],
      ["Kroger gives no aisle", ["ground chicken", "saffron"]],
    ]);
  });

  it("puts Vegetables and Fruit with Produce, and the front displays together", () => {
    const groups = walk([
      at("kale", "VEGETABLES"),
      at("pears", "FRUIT"),
      at("limes", "PRODUCE TABLE 3"),
      at("gum", "FRONT-OTHER"),
      at("candy", "ROLLING FIXTURES"),
    ]);
    expect(groups.map((g) => [g.heading, names(g.items)])).toEqual([
      ["Produce", ["kale", "pears", "limes"]],
      ["Other displays", ["gum", "candy"]],
    ]);
  });

  it("reads a department however Kroger cases it", () => {
    expect(walk([at("a", "Produce"), at("b", "PRODUCE"), at("c", "aisle 7")]).map((g) => g.heading))
      .toEqual(["Produce", "Aisle 7"]);
  });

  it("has no groups for no lines", () => {
    expect(walk([])).toEqual([]);
  });
});

describe("tableOf", () => {
  it("is the table within Produce, which the heading folds away", () => {
    expect(tableOf("PRODUCE TABLE 6")).toBe("table 6");
    expect(tableOf("PRODUCE")).toBeNull();
    expect(tableOf("AISLE 6")).toBeNull();
  });
});

describe("counts", () => {
  it("sets the marked and the sent lines apart from those to buy", () => {
    expect(
      counts([at("a", null), at("b", null, { status: "have" }), at("c", null), sentItem()]),
    ).toEqual({ toBuy: 2, have: 1, sent: 1, total: 4 });
  });
});

describe("shelves", () => {
  const have = at("have", null, { status: "have" });
  const fresh = at("fresh", null, { status: "have" });
  const lines = [at("buy", null), have, fresh, sentItem({ key: "sent", name: "sent" })];

  it("keeps the lines to buy, and those marked in this visit, in the aisles", () => {
    const { aisles, sent, haveIt } = shelves(lines, new Set(["have"]));
    expect(names(aisles)).toEqual(["buy", "fresh"]);
    expect(names(sent)).toEqual(["sent"]);
    expect(names(haveIt)).toEqual(["have"]);
  });

  it("folds nothing when nothing was marked as the list loaded", () => {
    expect(names(shelves(lines, new Set()).aisles)).toEqual(["buy", "have", "fresh"]);
  });
});

describe("sentLabel", () => {
  const sent_at = "2026-12-20T17:00:00";

  it("says when a covered line was sent", () => {
    expect(sentLabel(sentItem({ sent: sentInfo({ sent_at }) }))).toBe("Sent Sun Dec 20");
  });

  it("says when Kroger has not confirmed it", () => {
    expect(sentLabel(sentItem({ sent: sentInfo({ sent_at, uncertain: true }) }))).toBe(
      "Sent Sun Dec 20, not confirmed",
    );
  });

  it("says how many went and what is left when the line is only partly covered", () => {
    const part = at("beef", null, { sent: sentInfo({ sent_at, quantity: 1 }), still: ["½ lb"] });
    expect(sentLabel(part)).toBe("1 sent Sun Dec 20, still ½ lb");
    const unsure = { ...part, sent: sentInfo({ sent_at, quantity: 2, uncertain: true }), still: ["½ lb", "2 tbsp"] };
    expect(sentLabel(unsure)).toBe("2 sent Sun Dec 20, not confirmed, still ½ lb + 2 tbsp");
  });

  it("is nothing for a line no send covers", () => {
    expect(sentLabel(at("a", null))).toBeNull();
  });
});

describe("coverage", () => {
  const pricing = (priced: number, total_lines: number): GroceryPricing => ({
    store: riverside,
    total: 10,
    saved: 0,
    priced,
    total_lines,
  });

  it("says all of them when it is all of them", () => {
    expect(coverage(pricing(26, 26), [])).toBe(`All 26 products priced at ${riverside.name}`);
    expect(coverage(pricing(1, 1), [])).toBe(`1 product priced at ${riverside.name}`);
  });

  it("splits the shortfall by its cause", () => {
    const lines = [
      at("saffron", null, { issue: "no_match" }),
      at("lettuce", "PRODUCE", { issue: "unsized" }),
      at("onion", "PRODUCE"),
    ];
    expect(coverage(pricing(2, 3), lines)).toBe(
      `2 of 3 products priced at ${riverside.name}, 1 with no match, 1 needs a look`,
    );
  });

  it("does not count a marked line's problem, since it is not being bought", () => {
    const lines = [at("saffron", null, { issue: "no_match", status: "have" })];
    expect(coverage(pricing(2, 2), lines)).toBe(`All 2 products priced at ${riverside.name}`);
  });
});

describe("a line's money", () => {
  it("is what covering the week costs, then the offer, then the shelf price", () => {
    const total = (price: Parameters<typeof itemPrice>[0]) =>
      lineTotal(groceryItem({ price: itemPrice(price) }));
    expect(total({ regular: 6.79, promo: 6.49, estimated: 12.98 })).toBe(12.98);
    expect(total({ regular: 6.79, promo: 6.49 })).toBe(6.49);
    expect(total({ regular: 6.79 })).toBe(6.79);
    expect(lineTotal(groceryItem())).toBeNull();
  });

  it("keeps the old price only beside a real offer", () => {
    expect(shelfPrice(itemPrice({ regular: 3, promo: 2 }))).toEqual({ now: 2, was: 3 });
    expect(shelfPrice(itemPrice({ regular: 3, promo: 3 }))).toEqual({ now: 3, was: null });
    expect(shelfPrice(itemPrice({ regular: 3, promo: 0 }))).toEqual({ now: 3, was: null });
  });
});

describe("productLine", () => {
  it("is Kroger's words and size, with the table Produce folded away", () => {
    expect(productLine(itemPrice({ description: "Carrots", size: "1 lb", aisle: "PRODUCE" })))
      .toBe("Carrots, 1 lb");
    expect(productLine(itemPrice({ description: "Onions", size: "", aisle: "PRODUCE TABLE 6" })))
      .toBe("Onions · table 6");
  });
});

describe("problem", () => {
  const of = (issue: LineIssue | null, rest: Partial<GroceryItem> = {}) =>
    problem(groceryItem({ issue, amounts: ["1 head"], price: itemPrice({ size: "1 ct" }), ...rest }));

  it("says what could not be sized against what, and what was done about it", () => {
    expect(of("unsized")).toEqual({
      label: "Can't size",
      detail: "1 head against a 1 ct product, priced as 1.",
      fix: "product",
    });
    expect(of("unsized", { price: itemPrice({ size: "1 package" }) })!.detail).toBe(
      "1 head against 1 package, priced as 1.",
    );
    expect(of("unsized", { price: itemPrice({ size: "" }) })!.detail).toBe(
      "The amount can't be set against the package, priced as 1.",
    );
  });

  it("says a shelf is empty, and that nothing matched", () => {
    expect(of("out_of_stock")).toEqual({
      label: "Out of stock",
      detail: "at this store today.",
      fix: "product",
    });
    expect(of("no_match", { price: null })).toEqual({
      label: "No match",
      detail: "Nothing at this store matched.",
      fix: "product",
    });
  });

  it("reads an empty shelf off the product too, when no other problem is given", () => {
    expect(of(null, { price: itemPrice({ in_stock: false }) })!.label).toBe("Out of stock");
  });

  it.each(["amount_in_name", "no_amount", "check_line"] as const)(
    "sends %s to the recipe, where the fault is",
    (issue) => {
      expect(of(issue)!.fix).toBe("recipe");
    },
  );

  it("has nothing to say of a sound line, or of one not being bought", () => {
    expect(of(null)).toBeNull();
    expect(of("unsized", { status: "have" })).toBeNull();
  });
});

describe("moveRange", () => {
  it("takes a new date as it is when the range still runs forwards", () => {
    expect(moveRange({ start: "2026-12-14", end: "2026-12-20" }, { start: "2026-12-16" })).toEqual({
      start: "2026-12-16",
      end: "2026-12-20",
    });
  });

  it("moves the other end by as much when the two would cross", () => {
    const week = { start: "2026-12-14", end: "2026-12-20" };
    expect(moveRange(week, { start: "2026-12-21" })).toEqual({
      start: "2026-12-21",
      end: "2026-12-27",
    });
    expect(moveRange(week, { end: "2026-12-10" })).toEqual({
      start: "2026-12-04",
      end: "2026-12-10",
    });
  });

  it("ignores a year still being typed", () => {
    expect(moveRange({ start: "2026-12-14", end: "2026-12-20" }, { end: "0202-12-25" })).toBeNull();
  });

  it("ignores a date being cleared", () => {
    expect(moveRange({ start: "2026-12-14", end: "2026-12-20" }, { end: "" })).toBeNull();
  });
});

describe("unavailableNote", () => {
  it("warns when the product is known not to be offered the way it was chosen", () => {
    expect(unavailableNote(["DELIVERY"], "DELIVERY")).toBe("Kroger may not offer this for delivery");
    expect(unavailableNote(["PICKUP"], "PICKUP")).toBe("Kroger may not offer this for pickup");
  });

  it("says nothing about the other way, or when nothing is known", () => {
    expect(unavailableNote(["DELIVERY"], "PICKUP")).toBeNull();
    expect(unavailableNote([], "DELIVERY")).toBeNull();
  });
});
