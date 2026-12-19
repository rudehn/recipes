/**
 * Classes the recipe page's parts share: the ingredients and steps cards, and
 * the mark on a row the app sent the reader to, in the ingredient list and the
 * nutrition breakdown alike.
 */

import { cn } from "@rudehn/ui";

/**
 * On a phone, the page's side padding given back, so a part meets both edges
 * of the screen: the page's own gutters, which grow past the notch in
 * landscape, rather than a copy of their usual size.
 */
export const FULL_BLEED =
  "phone:-mr-(--legacy-page-gutter-right) phone:-ml-(--legacy-page-gutter-left)";

/**
 * The ingredients and steps cards' shared edges: side by side they are cards
 * like any other, and on a phone they run edge to edge and lose their sides,
 * each a band of its own, with the page's gutters inside instead.
 */
export const DETAIL_CARD = cn(
  "min-w-0 phone:rounded-none phone:border-x-0 phone:shadow-none",
  FULL_BLEED,
  "phone:pr-(--legacy-page-gutter-right) phone:pl-(--legacy-page-gutter-left)",
);

/**
 * On a phone, what is scrolled to stops clear of the tab bar along the bottom
 * (its home-indicator inset included, as the bar's own padding has it) rather
 * than behind it.
 */
export const ABOVE_TAB_BAR =
  "phone:scroll-mb-[calc(var(--legacy-tabbar)+env(safe-area-inset-bottom))]";

/**
 * A row the app sent the reader to: an ingredient a grocery line stood for, or
 * a nutrition line "Needs a look" named. Tinted rather than recoloured, so it
 * is findable at a glance while still reading as a row like the rest; the
 * margins pay the padding back, so the columns stay in line, and the rules
 * that would run into the tint go. The scroll margins clear the sticky header
 * and, on a phone, the tab bar along the bottom (its home-indicator inset
 * included, as the bar's own padding has it); they are what the page reads
 * back to judge whether the row is in view. No focus ring: the row is focused
 * only because the app moved the reader here.
 */
export const MARKED_ROW = cn(
  "-mx-3 scroll-mt-(--legacy-topbar-clearance) rounded-md border-transparent bg-accent px-3",
  ABOVE_TAB_BAR,
  "focus:outline-none [&+li]:border-t-transparent",
);
