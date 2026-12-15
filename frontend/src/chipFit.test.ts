import { describe, expect, it } from "vitest";

import { cardTagsThatFit, chipsThatFit, naturalWidth } from "./chipFit";

const line = { gap: 4, plus: 30 };

describe("chipsThatFit", () => {
  it("keeps every chip when they all fit and there is nothing left to count", () => {
    expect(chipsThatFit({ ...line, widths: [50, 50, 50], total: 3, room: 158 })).toBe(3);
  });

  it("leaves room for the count beside the chips it keeps", () => {
    // 3 chips are 158 wide and fit alone, but "+2" needs 34 more beside them.
    expect(chipsThatFit({ ...line, widths: [50, 50, 50], total: 5, room: 180 })).toBe(2);
    expect(chipsThatFit({ ...line, widths: [50, 50, 50], total: 5, room: 192 })).toBe(3);
  });

  it("gives up a chip to the count rather than wrapping it onto a line alone", () => {
    // Dropping the third chip makes room for "+1" where both would not fit.
    expect(chipsThatFit({ ...line, widths: [80, 60, 70], total: 3, room: 200 })).toBe(2);
  });

  it("keeps the first chip however narrow the line, to be cut short instead", () => {
    expect(chipsThatFit({ ...line, widths: [300, 50], total: 4, room: 100 })).toBe(1);
  });

  it("keeps them all where nothing has been laid out to measure", () => {
    // jsdom, or a card not yet on screen: every width is zero.
    expect(chipsThatFit({ gap: 0, plus: 0, widths: [0, 0, 0], total: 5, room: 0 })).toBe(3);
  });

  it("is nothing for no chips", () => {
    expect(chipsThatFit({ ...line, widths: [], total: 0, room: 200 })).toBe(0);
  });
});

/** Gives an element the widths layout would, which jsdom never does. */
function laidOut<T extends HTMLElement>(el: T, widths: Partial<Record<"offsetWidth" | "scrollWidth" | "clientWidth", number>>): T {
  for (const [key, value] of Object.entries(widths)) {
    Object.defineProperty(el, key, { configurable: true, value });
  }
  return el;
}

/** A card's tag: a badge holding its name, the name cut short by `cut`. */
function tag(width: number, cut = 0) {
  const name = laidOut(document.createElement("span"), {
    scrollWidth: width - 16 + cut,
    clientWidth: width - 16,
  });
  const badge = laidOut(document.createElement("span"), { offsetWidth: width });
  badge.append(name);
  return badge;
}

describe("naturalWidth", () => {
  it("adds back what a chip's name is cut short by", () => {
    expect(naturalWidth({ offsetWidth: 60 }, { scrollWidth: 94, clientWidth: 44 })).toBe(110);
  });

  it("is the chip's own width when its name is whole, or it has none", () => {
    expect(naturalWidth({ offsetWidth: 60 }, { scrollWidth: 44, clientWidth: 44 })).toBe(60);
    expect(naturalWidth({ offsetWidth: 60 }, null)).toBe(60);
  });
});

describe("cardTagsThatFit", () => {
  function row(room: number, chips: HTMLElement[], plus: number) {
    const el = laidOut(document.createElement("div"), { clientWidth: room });
    el.style.columnGap = "4px";
    el.append(...chips, laidOut(document.createElement("span"), { offsetWidth: plus }));
    return el;
  }

  it("judges a first tag already cut short at the width it wants, not the one it was cut to", () => {
    // Cut to 60, the first tag reads as fitting beside the other two in 200
    // (60 + 4 + 60 + 4 + 60 = 188); at the 110 it wants, it does not, and
    // the last tag goes to the count: 110 + 4 + 60 + 4 + "+1" 20 = 198.
    const cut = row(200, [tag(60, 50), tag(60), tag(60)], 20);
    expect(cardTagsThatFit(cut, 3)).toBe(2);

    const whole = row(200, [tag(60), tag(60), tag(60)], 20);
    expect(cardTagsThatFit(whole, 3)).toBe(3);
  });

  it("measures the count chip, last in the row, as the room the count needs", () => {
    // Five tags in all, three candidates: "+2" at 30 leaves room for two.
    expect(cardTagsThatFit(row(200, [tag(60), tag(60), tag(60)], 30), 5)).toBe(2);
  });

  it("is nothing for an empty row", () => {
    expect(cardTagsThatFit(laidOut(document.createElement("div"), { clientWidth: 200 }), 0)).toBe(0);
  });
});
