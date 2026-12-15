/**
 * The stylesheet invariants no rendered test can see.
 *
 * jsdom has no layout and applies no stylesheet, so a page test cannot notice
 * that a field went back under 16px - and neither can a person, on the laptop
 * where it does nothing. It shows up only on an iPhone, as the app being
 * zoomed in and staying that way, which is a long way from the line that
 * caused it.
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { PHONE, below } from "./layout";

const css = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

/**
 * The size at which iOS Safari stops zooming the page when a control takes
 * focus. Not a design choice and not ours to change - it is the platform's,
 * and it is written here so the assertions below can say why.
 */
const IOS_ZOOM_FLOOR = 16;

/** Every touch device, whatever its width - see the block itself for why. */
const TOUCH = "(pointer: coarse)";

/** The body of the first @media block matching `query`, braces balanced. */
function mediaBlock(query: string): string {
  const start = css.indexOf(`@media ${query} {`);
  expect(start, `styles.css has no "@media ${query}" block`).toBeGreaterThan(-1);

  let depth = 0;
  for (let i = css.indexOf("{", start); i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) {
      return css.slice(css.indexOf("{", start) + 1, i);
    }
  }
  throw new Error(`Unbalanced braces after "@media ${query}"`);
}

function token(name: string): number {
  const match = new RegExp(`${name}:\\s*([\\d.]+)px`).exec(css);
  if (!match) throw new Error(`styles.css declares no ${name}`);
  return Number(match[1]);
}

describe("form controls on a touch screen", () => {
  it("sets them at or above the size iOS zooms below", () => {
    expect(token("--legacy-text-control")).toBeGreaterThanOrEqual(IOS_ZOOM_FLOOR);
  });

  it("reaches for that size rather than inheriting the body's", () => {
    // --legacy-text-body is deliberately under the floor - it is what the page reads
    // at - which is exactly why a field on a touch screen cannot inherit it.
    expect(token("--legacy-text-body")).toBeLessThan(IOS_ZOOM_FLOOR);
    expect(mediaBlock(TOUCH)).toMatch(
      /input,\s*select,\s*textarea\s*\{\s*font-size:\s*var\(--legacy-text-control\);\s*\}/,
    );
  });

  /**
   * Asked of the pointer, not the width. An iPad in portrait is 768px across -
   * wider than any phone breakpoint, and zooming exactly the same - so a rule
   * that lived in the phone block would leave the tablet broken and look fixed.
   */
  it("asks about the pointer rather than the width", () => {
    expect(mediaBlock(below(PHONE))).not.toMatch(/input,\s*select,\s*textarea/);
  });

  it("leaves no rule setting one smaller after that", () => {
    for (const block of [mediaBlock(TOUCH), mediaBlock(below(PHONE))]) {
      const rules = [...block.matchAll(/([^{}]*(?:input|select|textarea)[^{}]*)\{([^}]*)\}/g)];
      for (const [, selector, body] of rules) {
        const size = /font-size:\s*([\d.]+)px/.exec(body);
        if (!size) continue;
        expect(
          Number(size[1]),
          `${selector.trim()} sets a font-size iOS will zoom the page for`,
        ).toBeGreaterThanOrEqual(IOS_ZOOM_FLOOR);
      }
    }
  });
});

/**
 * The date fields, which are a different control on the device than anywhere
 * a test can reach.
 *
 * Safari on a phone draws input[type=date] as its own native control, sized to
 * itself, and that size wins over the width the page asks for until the
 * appearance is reset. A desktop WebKit draws the desktop control instead, so
 * this is invisible to a laptop browser and to Playwright's WebKit alike - it
 * was found on an actual iPhone and can only be re-found on one. What is
 * assertable is that the rules that answer it are still here.
 */
describe("date fields", () => {
  const touch = () => mediaBlock(TOUCH);

  it("resets the native appearance that carries the sizing", () => {
    expect(touch()).toMatch(
      /input\[type="date"\]\s*\{[^}]*-webkit-appearance:\s*none/,
    );
    expect(touch()).toMatch(/input\[type="date"\]\s*\{[^}]*[^-]appearance:\s*none/);
  });

  /**
   * The load-bearing one. min-width beats max-width in the cascade, so a
   * control demanding a width of its own cannot be reined in by the max-width
   * backstop below - only by being told its minimum is nothing.
   */
  it("lets the control be narrower than it would choose", () => {
    expect(touch()).toMatch(/input\[type="date"\]\s*\{[^}]*min-width:\s*0/);
  });

  it("keeps a backstop on every control, and the calendar glyph off touch", () => {
    // Weaker than min-width, but it catches the ordinary case of a control
    // simply being given too much room.
    // The design system's Input and Textarea are w-full, so the old rule's
    // backstop has only the old controls left to hold.
    expect(css).toMatch(
      /:where\(input:not\(\.text-control\), select, textarea:not\(\.text-control\)\)\s*\{[^}]*max-width:\s*100%/,
    );
    // Scoped to a coarse pointer: a mouse-driven browser draws a calendar icon
    // for itself, and resetting the appearance there would throw it away.
    const outside = css.replace(touch(), "");
    expect(outside).not.toMatch(/input\[type="date"\]/);
  });
});

/**
 * The quick row under the recipe search. The tag bar it replaced scrolled
 * sideways on a phone, which left On sale and All tags reachable only by
 * swiping; the row is one line that never scrolls, and QuickRow leaves a tag
 * that would not fit to All tags. That it never scrolls, and drops its counts
 * on a phone to make room, is what a stylesheet can be held to without a
 * browser to lay it out.
 */
describe("the quick row", () => {
  const rule = (block: string, selector: string) => {
    const match = new RegExp(`(?:^|[\\s}])${selector.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`).exec(
      block,
    );
    expect(match, `no ${selector} rule`).not.toBeNull();
    return match![1];
  };

  it("is one line that never scrolls sideways", () => {
    const row = rule(css, ".quick-row");
    expect(row).toMatch(/overflow:\s*hidden/);
    expect(row).not.toMatch(/flex-wrap:\s*wrap/);
  });

  it("drops its counts on a phone", () => {
    expect(rule(mediaBlock(below(PHONE)), ".quick-row .count")).toMatch(/display:\s*none/);
  });

  it("follows its last tag at every width", () => {
    // A tail pushed to the line's far end left a gap between it and the
    // tags: three tags wide on a desktop, and on a phone whatever the next
    // tag that did not fit would have taken.
    const tails = (block: string) =>
      [...block.matchAll(/(?:^|[\s},])\.quick-tail\s*\{([^}]*)\}/g)].map((m) => m[1]).join("");
    expect(tails(css)).not.toMatch(/margin-left:\s*auto/);
  });

  it("gives its chips a full tap's height on a phone", () => {
    // Standalone controls take the whole --legacy-tap; the row's smaller type had
    // left its chips 39px tall.
    expect(rule(mediaBlock(below(PHONE)), ".quick-row .tag-pill")).toMatch(
      /min-height:\s*var\(--legacy-tap\)/,
    );
  });

  it("keeps the first chip's count on its name's line", () => {
    // A name that hides its overflow takes its bottom edge for a baseline,
    // and the count beside it sank three pixels below every other count.
    expect(rule(css, ".quick-name")).toMatch(/overflow:\s*clip/);
  });
});

/**
 * The controls above the recipes. Named grid rows stayed in the grid when
 * what filled them was absent - the quick row before its tags arrive, the
 * result line before the first answer - each keeping both gaps, and the
 * recipes jumped when the row came in.
 */
describe("the Recipes page controls", () => {
  const rules = (selector: string) =>
    [...css.matchAll(new RegExp(`(?:^|[\\s}])${selector.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`, "g"))].map(
      (m) => m[1],
    );

  it("place by column alone, so an absent row leaves no gap", () => {
    const controls = rules(".recipes-controls");
    expect(controls.length).toBeGreaterThan(0);
    for (const rule of controls) expect(rule).not.toMatch(/grid-template-areas/);
  });

  it("wrap the search's typing by its least width, keeping Clear on its line", () => {
    // A text field's own width is about twenty characters; wrapped by that,
    // Clear dropped to a line of its own under a phone's tokens.
    expect(rules(".recipe-search-box input:focus")[0]).toMatch(/flex:\s*1 1 120px/);
  });
});

/**
 * The Ingredients switcher on a phone. In the phone's equal thirds, "Needs a
 * look 47" broke over two lines beside an "All 107" with room to spare, and
 * the control stopped short of the row's end. Each option sized to its label
 * fits all three on one line, which only a laid-out page can show.
 */
describe("the Ingredients switcher on a phone", () => {
  const rule = (selector: string) => {
    const match = new RegExp(`(?:^|[\\s}])${selector.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`).exec(
      mediaBlock(below(PHONE)),
    );
    expect(match, `the phone block has no ${selector} rule`).not.toBeNull();
    return match![1];
  };

  it("takes the whole row", () => {
    expect(rule(".ingredients-controls .ingredients-switcher")).toMatch(/flex-basis:\s*100%/);
  });

  it("sizes each option by its label rather than in equal thirds", () => {
    expect(rule(".ingredients-switcher > button")).toMatch(/flex:\s*1 1 auto/);
  });

  it("has no rule left for the old segmented track", () => {
    expect(css).not.toMatch(/\.segmented\b/);
  });
});

describe("the import switcher", () => {
  it("hugs its options beside the import box's column", () => {
    const match = /\.import-box \.import-switcher\s*\{([^}]*)\}/.exec(css);
    expect(match, "no base .import-box .import-switcher rule").not.toBeNull();
    expect(match![1]).toMatch(/align-self:\s*flex-start/);
  });

  it("stretches on a phone with each option a share of the row", () => {
    const phone = mediaBlock(below(PHONE));
    expect(/\.import-box \.import-switcher\s*\{([^}]*)\}/.exec(phone)?.[1]).toMatch(/align-self:\s*stretch/);
    expect(/\.import-switcher > button\s*\{([^}]*)\}/.exec(phone)?.[1]).toMatch(/flex:\s*1\s*;/);
  });
});

describe("the phone's edges", () => {
  it("pays the safe-area inset on everything the content reaches", () => {
    const phone = mediaBlock(below(PHONE));
    // The top bar and the page are the two elements that span the full width,
    // so in landscape on a notched phone they are the two that run under it.
    for (const selector of [".topbar-inner", ".page"]) {
      const rule = new RegExp(`\\${selector}\\s*\\{([^}]*)\\}`).exec(phone);
      expect(rule, `the phone block has no ${selector} rule`).not.toBeNull();
      expect(rule![1]).toContain("env(safe-area-inset-left)");
      expect(rule![1]).toContain("env(safe-area-inset-right)");
    }
  });

  it("keeps the tab bar clear of the home indicator", () => {
    const bar = /\.tabbar\s*\{([^}]*)\}/.exec(css);
    expect(bar).not.toBeNull();
    expect(bar![1]).toContain("env(safe-area-inset-bottom)");
  });

  it("leaves the page room to scroll clear of the tab bar", () => {
    // Both read --legacy-tabbar, so the bar's height and the room left for it cannot
    // be changed apart.
    expect(css).toMatch(/\.tabbar a\s*\{[^}]*min-height:\s*var\(--legacy-tabbar\)/);
    expect(mediaBlock(below(PHONE))).toMatch(
      /\.page\s*\{[^}]*padding-bottom:[^;]*var\(--legacy-tabbar\)/,
    );
  });

  it("lets the controls beside a recipe's photo be narrower than a file input wants", () => {
    // A file input is as wide as the platform draws it - about 360px in
    // Chrome on a phone - and a flex item will not shrink below its content
    // unless told it may. Beside the photo's preview that ran the column off
    // the screen, and the whole edit form scrolled sideways.
    expect(css).toMatch(/\.image-drop-actions\s*\{[^}]*min-width:\s*0/);
  });
});

/**
 * Needs a look, by recipe: a card per recipe, the recipe on the left and its
 * lines on the right. When the right-hand block was as wide as its longest
 * line, every card's lines started somewhere else and the list read ragged -
 * visible only laid out, so what is assertable is that the split is the
 * card's, not the content's.
 */
describe("Needs a look's recipe cards", () => {
  const rule = (selector: string) =>
    new RegExp(`(?:^|\\n)${selector.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

  it("splits every card at the same place, whatever its lines say", () => {
    expect(rule(".attention-recipe")).toMatch(/display:\s*grid/);
    expect(rule(".attention-recipe")).toMatch(
      /grid-template-columns:\s*minmax\(0,\s*\d+fr\)\s+minmax\(0,\s*\d+fr\)/,
    );
  });

  it("lets no right-hand block size itself to its content", () => {
    expect(rule(".attention-groups"), ".attention-groups has no rule").not.toBe("");
    expect(rule(".attention-groups")).not.toMatch(/max-width|flex:\s*none/);
  });
});

/**
 * A recipe's amounts and names, which jsdom lays out no more than it does
 * anything else. Laid out one row at a time, a long amount ("½ teaspoon") was
 * squeezed to the column's minimum and ran into its name - found in real
 * recipes, and only visible in a browser. What is assertable is that the rows
 * still share the list's columns, which is what keeps the amount column as
 * wide as the widest amount.
 */
describe("the ingredient list", () => {
  it("gives every row the list's columns, so names start after the widest amount", () => {
    expect(css).toMatch(/\.ingredient-list\s*\{[^}]*display:\s*grid/);
    expect(css).toMatch(/\.ingredient-list li\s*\{[^}]*grid-template-columns:\s*subgrid/);
  });
});

/**
 * A row on the Ingredients page, in All and Needs a look. It once shared
 * .ingredient-row with the recipe form, whose row is a grid of amount, unit,
 * name and delete button - so a name sat in the 90px amount column on a
 * laptop and under its own tags on a phone. jsdom lays out neither, so what
 * is assertable is that the two rows no longer share a class.
 */
describe("a row on the Ingredients page", () => {
  const page = readFileSync(resolve(process.cwd(), "src/pages/IngredientsPage.tsx"), "utf8");

  it("has a class of its own rather than the recipe form's row", () => {
    expect(page).not.toMatch(/className="ingredient-row"/);
    expect(page).toMatch(/className="ingredient-entry"/);
  });

  it("is a stack, with no columns of its own", () => {
    const rules = [...css.matchAll(/(?:^|\n)\s*\.ingredient-entry\s*\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const [, body] of rules) expect(body).not.toMatch(/grid-template/);
  });
});

/**
 * The planner's week grid at its narrowest. A card there has about 100px of
 * text, less beside a menu, and a flex item will not shrink below its longest
 * word, so "Hashbrown" once pushed the menu out of its card. Allowed to
 * shrink, the title breaks long words where a dictionary would, with a
 * hyphen, rather than anywhere at all.
 */
describe("a planned meal's title", () => {
  const rule = /\.plan-entry a\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

  it("may be narrower than its longest word", () => {
    expect(rule).toMatch(/min-width:\s*0/);
  });

  it("hyphenates a word that cannot fit, and breaks one only as a last resort", () => {
    expect(rule).toMatch(/hyphens:\s*auto/);
    expect(rule).toMatch(/overflow-wrap:\s*break-word/);
    expect(rule).not.toMatch(/overflow-wrap:\s*anywhere/);
  });
});

/**
 * A recipe's title on its card. The card clips what overflows it, so a title
 * that is one long word lost its end instead of wrapping. It breaks plainly,
 * with no hyphen added to the recipe's name.
 */
describe("a recipe card's title", () => {
  const rule = /(?:^|\n)\.recipe-card h3\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

  it("breaks a word that cannot fit rather than losing its end, with no hyphen", () => {
    expect(rule).toMatch(/overflow-wrap:\s*break-word/);
    expect(rule).not.toMatch(/hyphens/);
  });
});

/**
 * A tap on a phone. Chrome and Safari flash their own translucent blue over
 * whatever was tapped, which is nobody's colour in this app; the app's own
 * pressed states say the same thing in its own terms.
 */
describe("a tap", () => {
  const body = /(?:^|\n)body\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

  it("draws no platform highlight", () => {
    expect(body).toMatch(/-webkit-tap-highlight-color:\s*transparent/);
  });

  it("still shows that it landed, on everything tappable without a pressed state of its own", () => {
    // The list may hold :not(...) of its own, so its parentheses are matched
    // one level deep rather than stopping at the first ")".
    const list = String.raw`(?:[^()]|\([^()]*\))*`;
    expect(css).toMatch(new RegExp(String.raw`:where\(${list}button${list}\):active\s*\{[^}]*opacity`));
  });
});

/**
 * A dialog that says something rather than listing things - the merge
 * preview, the lines read again, the unmerge question. The dialog itself has
 * no padding, because its lists run to its edges, so words put straight into
 * it touched both sides of a phone's sheet. They go in a body on the
 * header's edges, which on a phone also keeps its answers clear of the home
 * indicator.
 */
/**
 * An ingredient's page lays each panel out as a grid, and a grid stretches
 * what it holds: "Keep stocked" and "Stop keeping stocked" were drawn as
 * bars across the panel with their labels at one end.
 */
describe("an ingredient's panels", () => {
  it("leave each button at its own width", () => {
    expect(css).toMatch(/\.ingredient-facts\s*\{[^}]*justify-items:\s*start/);
  });

  it("give a line's name the whole width on a phone, above its amount", () => {
    // In three fifths of a phone's width "black beans, drained and rinsed"
    // read "black beans, drained a", and the name is what a fix is checking.
    const phone = mediaBlock(below(PHONE));
    expect(phone).toMatch(/\.line-fixer-fields\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) minmax\(0, 1fr\)/);
    expect(phone).toMatch(/\.line-fixer-fields > :nth-child\(3\)\s*\{[^}]*grid-area:\s*1 \/ 1 \/ 2 \/ 3/);
    // The phone's rule wins only if the one it overrides comes first; these
    // rules once sat at the end of the file, where they beat it.
    expect(css.search(/\n\.line-fixer-fields\s*\{/)).toBeLessThan(css.indexOf(`@media ${below(PHONE)} {`));
  });

  it("say a line read again is unchanged more quietly than the line that changed", () => {
    // Written as a bare "muted" class, which is only styled inside a panel's
    // facts, it came out in full ink beside the muted line it was about.
    expect(css).toMatch(/\.reread-list \.unchanged\s*\{[^}]*color:\s*var\(--legacy-muted\)/);
  });

  it("underline each recipe line, which opens the recipe at it", () => {
    // In plain ink the line read as text that happened to have a Fix button.
    expect(css).toMatch(/\.ingredient-lines \.line a\s*\{[^}]*text-decoration:\s*underline/);
  });

  /**
   * The suggested merges are the list page's rows, which are inset and
   * ruled off; in a card that started them a step in from the heading and
   * left a stray rule just inside the card's bottom edge.
   */
  it("hold the suggested merges on their own edges, with no rule under the last", () => {
    expect(css).toMatch(/\.suggestions-card \.suggestion-row\s*\{[^}]*padding-inline:\s*0/);
    // The first question, not the card body's first child: the heading's
    // sentence can come before it.
    expect(css).toMatch(
      /\.suggestions-card \.suggestion-row:nth-child\(1 of \.suggestion-row\)\s*\{[^}]*padding-top:\s*0/,
    );
    expect(css).toMatch(/\.suggestions-card \.suggestion-row:last-child\s*\{[^}]*border-bottom:\s*none/);
  });

  /**
   * A merge question's answers are control-height rows 8px apart, so the
   * plain 8px between the list's items put the next question as close to
   * the last answer as the answers are to each other, and it floated
   * between two groups instead of heading its own.
   */
  it("stand each merge question off the answers above it, further than its answers stand apart", () => {
    expect(css).toMatch(
      /\.merge-changes > li:has\(\[role="radiogroup"\]\)\s*\{[^}]*margin-top:\s*var\(--legacy-space-20\)/,
    );
  });
});

/**
 * Settings stacks its cards, and nothing in a card keeps it off the next:
 * the store and the Kroger account were drawn touching whenever nothing
 * stood between them.
 */
describe("the settings page", () => {
  it("has no rule left for the page's frame or its store", () => {
    expect(css).not.toMatch(/\.(settings-layout|settings-card|store-(current|pointer|search|zip-field|result|detail)|inline-link)\b/);
  });

  it("has no rule left for the Labels card", () => {
    expect(css).not.toMatch(/\.label-(list|rename)\b/);
  });

  it("has no rule left for the Kroger cart card", () => {
    expect(css).not.toMatch(/\.(callback-address|cart-off|cart-connection)\b/);
  });
});

/**
 * The design system's Card draws every titled card now; a rule left on the
 * old classes would match nothing and say something untrue about the screen.
 */
describe("the old panel rules", () => {
  it("has no rule left for the old panel", () => {
    expect(css).not.toMatch(/\.panel(?:-head)?(?![\w-])/);
  });
});

/**
 * The design system's Alert draws every banner now, and `mb-4` gives the ones
 * standing on their own the gap below; a rule left on the old classes would
 * match nothing and say something untrue about the screen.
 */
describe("the old banner rules", () => {
  it("has no rule left for the old banners", () => {
    expect(css).not.toMatch(/\.(?:error-banner|notice-banner|spaced)(?![\w-])/);
  });
});

/**
 * A description is written in paragraphs and lines, so it is shown in them,
 * and the field it is written in grows with it - but only so far, or a long
 * one would push the rest of the form off the screen.
 */
describe("a description", () => {
  it("keeps the line breaks written inside a paragraph", () => {
    expect(css).toMatch(/\.recipe-description p\s*\{[^}]*white-space:\s*pre-line/);
  });

  it("is written in a field that stops growing and scrolls", () => {
    expect(css).toMatch(/\.description-input\s*\{[^}]*max-height/);
  });
});

/**
 * How far below the sticky topbar a thing scrolled to has to land. It was
 * written out as 88px in four rules, one of which said it was the only one,
 * and a fifth place to change would have been easy to miss.
 */
describe("the topbar's clearance", () => {
  it("is written down once, as a token", () => {
    expect(css.match(/--legacy-topbar-clearance:\s*88px;/g)).toHaveLength(1);
    expect(css.match(/\b88px\b/g)).toHaveLength(1);
  });

  it("is what everything kept clear of the topbar uses", () => {
    for (const selector of [
      /\.nutrition-lines li\.highlighted\s*\{[^}]*scroll-margin-top:\s*var\(--legacy-topbar-clearance\)/,
      /\.nutrition-section\s*\{[^}]*scroll-margin-top:\s*var\(--legacy-topbar-clearance\)/,
      /\.agenda-day\s*\{[^}]*scroll-margin-top:\s*var\(--legacy-topbar-clearance\)/,
      /\.picks-collapsed \.picks-dock\s*\{[^}]*top:\s*var\(--legacy-topbar-clearance\)/,
      /\.picks-collapsed \.picks-sheet\s*\{[^}]*max-height:\s*calc\(100vh - var\(--legacy-topbar-clearance\)/,
    ]) {
      expect(css).toMatch(selector);
    }
  });
});

/**
 * The planner's label filter on a phone. Its chips run to the screen's edges
 * as they scroll, by a negative margin the row's padding pays back - and its
 * width has to grow by exactly that margin, or the row would be wider than
 * the screen and take the page sideways with it.
 */
describe("the label filter's row on a phone", () => {
  const rule = /(?:^|[\s}])\.label-filter-chips\s*\{([^}]*)\}/.exec(mediaBlock(below(PHONE)))?.[1];

  it("reaches past the page's margins by exactly what it is widened by", () => {
    expect(rule, "the phone block has no .label-filter-chips rule").toBeDefined();
    const margin = /margin-inline:\s*calc\(-1 \* (var\(--[\w-]+\))\)/.exec(rule!)?.[1];
    expect(margin).toBeDefined();
    expect(rule).toContain(`max-width: calc(100% + 2 * ${margin})`);
    expect(rule).toContain(`padding-inline: ${margin}`);
  });
});

describe("a phone sheet's last word", () => {
  it("is as wide as the sheet", () => {
    expect(css).toMatch(/\.meal-sheet-remove,\s*\.place-sheet-place\s*\{\s*flex:\s*1;\s*\}/);
  });

  it("stands Move or Copy off the day and meal above it, in a row it can stretch across", () => {
    expect(css).toMatch(
      /\.place-sheet-actions\s*\{[^}]*display:\s*flex;[^}]*margin-top:\s*var\(--legacy-space-12\)/,
    );
  });
});

/** Every checkbox in the app is its green, never the browser's blue. */
describe("a checkbox on the planner", () => {
  it("is the app's green", () => {
    for (const owner of ["label-checklist", "label-filter-unlabelled"]) {
      expect(css).toMatch(
        new RegExp(`\\.${owner} input\\[type="checkbox"\\][^{]*\\{[^}]*accent-color:\\s*var\\(--legacy-green\\)`),
      );
    }
  });
});

describe("a note mark", () => {
  it("lines up with the name on a phone's cook checklist", () => {
    const phone = mediaBlock("(max-width: 720px)");
    expect(phone).toMatch(/\.cook-checklist label,\s*\.cook-checklist \.note-mark-wrap\s*\{[^}]*padding-block:\s*var\(--legacy-space-12\)/);
  });

  it("draws above the tab bar", () => {
    expect(css).toMatch(/\.note-popover\s*\{[^}]*z-index:\s*var\(--legacy-z-hint\)/);
  });
});

describe("the old stylesheet's custom properties", () => {
  it("are all named --legacy-, so none can collide with the design system's", () => {
    const declared = [...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]);
    const used = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]);
    expect([...declared, ...used].filter((name) => !name.startsWith("--legacy-"))).toEqual([]);
  });
});

/**
 * Preflight is off, so the old element rules still reach the design system's
 * markup. Each rule that keeps one off steps around a component by a class it
 * always renders (pinned in designSystemMarkup.test.tsx), and goes when
 * preflight is turned on.
 */
describe("design-system markup beside the old element rules", () => {
  it("leaves no margin above a dialog's first words or below its last", () => {
    expect(css).toMatch(
      /\[data-slot="dialog-body"\] > :first-child\s*\{[^}]*margin-top:\s*0/,
    );
    expect(css).toMatch(
      /\[data-slot="dialog-body"\] > :last-child\s*\{[^}]*margin-bottom:\s*0/,
    );
  });

  it("leaves a design-system Button's press to the Button", () => {
    expect(css).toContain(
      String.raw`:where(button:not(.active\:translate-y-px), a:not(.active\:translate-y-px), summary):active`,
    );
  });

  it("keeps the old control rules off design-system text controls", () => {
    expect(css).toMatch(/:where\(input:not\(\.text-control\), select, textarea:not\(\.text-control\)\)\s*\{[^}]*padding:/);
    expect(css).toMatch(/:where\(input:not\(\.text-control\), select, textarea:not\(\.text-control\)\):focus\s*\{/);
  });

  it("writes design-system text controls in the page's type, not the browser's", () => {
    expect(css).toMatch(/:where\(\.text-control\)\s*\{[^}]*font:\s*inherit/);
  });

  it("takes the browser's frame off a design-system fieldset", () => {
    expect(css).toMatch(/fieldset:where\(\.min-w-0\)\s*\{[^}]*border:\s*0/);
  });

  it("keeps the old heading font off design-system titles", () => {
    expect(css).toMatch(/:where\(h1, h2, h3\)\.tracking-tight\s*\{[^}]*font-family:\s*inherit/);
  });

  it("takes the browser's margins off design-system paragraphs, a fieldset's error among them", () => {
    expect(css).toMatch(
      /p:where\(\.text-muted-foreground, \.text-destructive-text\)\s*\{[^}]*margin:\s*0/,
    );
  });
});

/**
 * The design system's Dialog draws every dialog now; a rule left on the old
 * classes would match nothing and say something untrue about the screen.
 */
describe("the old dialog", () => {
  it("has no rule left for the old dialog", () => {
    expect(css).not.toMatch(/\.modal(?:-backdrop)?(?![\w-])/);
  });
});

/**
 * The design system's EmptyState draws every empty state now, its icon
 * included; a rule left on the old classes would match nothing.
 */
describe("the old empty state", () => {
  it("has no rule left for the old empty state", () => {
    expect(css).not.toMatch(/\.empty-state(?![\w-])/);
  });
});

/**
 * The design system's PageHeader opens every page now, its description under
 * the title and its actions in a row of their own; a rule left on the old
 * classes would match nothing and say something untrue about the screen.
 */
describe("the old page head", () => {
  it("has no rule left for the old page head or toolbar", () => {
    expect(css).not.toMatch(/\.(?:page-head|toolbar|sub)(?![\w-])/);
  });
});

/**
 * A page's header keeps the old page head's placing: the gap below it, and on
 * a phone a tighter one and its actions on a line of their own, two or three
 * buttons splitting the width - a row you can hit.
 */
describe("a page's header", () => {
  const body = (block: string, selector: string) => {
    const escaped = selector.replace(/[.()>:]/g, "\\$&");
    const match = new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(block);
    expect(match, `no "${selector}" rule`).not.toBeNull();
    return match![1];
  };

  it("leaves a gap below it", () => {
    expect(body(css, ".page-header")).toMatch(/margin-bottom:\s*var\(--legacy-space-24\)/);
  });

  it("wraps its actions row rather than letting it run off a narrow page", () => {
    expect(body(css, ".page-actions")).toMatch(/flex-wrap:\s*wrap/);
  });

  it("sits tighter on a phone", () => {
    const phone = body(mediaBlock(below(PHONE)), ".page-header");
    expect(phone).toMatch(/margin-bottom:\s*var\(--legacy-space-16\)/);
    expect(phone).toMatch(/row-gap:\s*var\(--legacy-space-8\)\s*!important/);
  });

  it("gives its actions a line of their own on a phone, the buttons sharing it", () => {
    const phone = mediaBlock(below(PHONE));
    expect(body(phone, ".page-header > :has(> .page-actions)")).toMatch(/flex:\s*0 0 100%/);
    expect(body(phone, ".page-actions")).toMatch(/flex:\s*1/);
    expect(body(phone, ".page-actions > :is(button, a)")).toMatch(/flex:\s*1/);
  });
});

/**
 * The design system's Button draws every button now; a rule left on the old
 * classes would match nothing and say something untrue about the screen.
 */
describe("the old button rules", () => {
  it("are gone", () => {
    expect(css).not.toMatch(/\.(btn|icon-btn)(?![\w-])/);
  });
});

/**
 * A picker's search stays put above its list: the Dialog's body scrolls as a
 * whole, so the search is held at its top while the rows scroll under it.
 */
describe("a picker's search", () => {
  const rule = /\.modal-search\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";

  it("stays at the top of the dialog while its list scrolls", () => {
    expect(rule).toMatch(/position:\s*sticky/);
    // Held flush with the body's edge, above the body's own 4px top
    // padding: held at 0 it stopped 4px down, and the rows showed above it.
    expect(rule).toMatch(/top:\s*calc\(-1 \* var\(--legacy-space-4\)\)/);
    expect(rule).toMatch(/z-index:\s*var\(--legacy-z-raised\)/);
  });

  it("beats the dialog body's first-child reset, which it equals in weight, by coming after it", () => {
    const reset = css.indexOf('[data-slot="dialog-body"] > :first-child');
    expect(reset).toBeGreaterThan(-1);
    expect(css.indexOf(".modal-search:first-child")).toBeGreaterThan(reset);
  });

  it("takes in the body's top padding, so no row shows above it and its ring is not cut", () => {
    // Its ground is the dialog's bg-popover, set on the element (see
    // RecipeBits.test.tsx): this sheet keeps to its own properties.
    expect(rule).toMatch(/padding-top:\s*var\(--legacy-space-4\)/);
    expect(css).toMatch(
      /\.modal-search:first-child\s*\{[^}]*margin-top:\s*calc\(-1 \* var\(--legacy-space-4\)\)/,
    );
  });
});

/**
 * A picker holds one height while its search narrows, rather than shrinking
 * under the search's suggestions and jumping about with every letter, and its
 * body fills what the title leaves.
 */
describe("a picker dialog", () => {
  it.each([
    ["picks-sheet-dialog", "min(88vh, 640px)"],
    ["recipe-picker-dialog", "min(76vh, 640px)"],
  ])("%s keeps one height, its body filling it", (dialog, height) => {
    expect(css).toContain(`.${dialog} { height: ${height}; }`);
    expect(css).toContain(`.${dialog} > [data-slot="dialog-body"] { flex: 1; }`);
  });
});

/**
 * The design system's Badge draws every standing label and its Chip every
 * removable token now; a rule left on the old classes would match nothing and
 * say something untrue about the screen.
 */
describe("the old chip", () => {
  it("has no rule left for the old chip", () => {
    expect(css).not.toMatch(/\.(?:chip|tag-input-remove)(?![\w-])/);
  });
});

/**
 * A card's tags keep to one line: each badge at its own width, the first one
 * cut short with an ellipsis, and the ones given up to the count laid out out
 * of sight so the row can be measured again.
 */
describe("a card's tags", () => {
  const body = (selector: string) => {
    const escaped = selector.replace(/[.()>:*]/g, "\\$&");
    const match = new RegExp(`(?:^|[\\s}])${escaped}\\s*\\{([^}]*)\\}`).exec(css);
    expect(match, `no "${selector}" rule`).not.toBeNull();
    return match![1];
  };

  it("lays each tag out at its own width, on one line", () => {
    expect(body(".card-tags > *")).toMatch(/flex:\s*none/);
    expect(body(".card-tags > *")).toMatch(/white-space:\s*nowrap/);
  });

  it("cuts the first tag short with an ellipsis rather than running off the card", () => {
    expect(body(".card-tags > :first-child")).toMatch(/min-width:\s*0/);
    expect(body(".card-tag-name")).toMatch(/text-overflow:\s*ellipsis/);
  });

  it("keeps the spares out of sight and out of the flow", () => {
    const spare = body(".card-tags > .spare");
    expect(spare).toMatch(/position:\s*absolute/);
    expect(spare).toMatch(/visibility:\s*hidden/);
  });
});

/**
 * A token's remove button on a phone is a 32px target, reaching past the token
 * rather than making it taller, so a field of tokens stays a field's height.
 */
describe("a token's remove button on a phone", () => {
  it("reaches past the token to a 32px target", () => {
    const phone = mediaBlock(below(PHONE));
    const after = /:is\(\.tag-input-token, \.recipe-search-token\) > button::after\s*\{([^}]*)\}/.exec(
      phone,
    )?.[1];
    expect(after, "the phone block has no rule for a token's remove button").toBeDefined();
    expect(after).toMatch(/position:\s*absolute/);
    // 20px of button and 6px past it on every side.
    expect(after).toMatch(/inset:\s*calc\(var\(--legacy-space-6\) \* -1\)/);
  });
});
