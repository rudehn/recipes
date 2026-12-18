/**
 * Classes the recipe page's parts share: the ingredients and steps cards, and
 * the mark on a row the app sent the reader to, in the ingredient list and the
 * nutrition breakdown alike.
 */

import { cn } from "@rudehn/ui";

/**
 * The ingredients and steps cards' shared edges: side by side they are cards
 * like any other, and on a phone they give back the page's padding and lose
 * their sides, so each runs edge to edge as a band of its own.
 */
export const DETAIL_CARD =
  "min-w-0 phone:-mx-4 phone:rounded-none phone:border-x-0 phone:px-4 phone:shadow-none";

/**
 * A row the app sent the reader to: an ingredient a grocery line stood for, or
 * a nutrition line "Needs a look" named. Tinted rather than recoloured, so it
 * is findable at a glance while still reading as a row like the rest; the
 * margins pay the padding back, so the columns stay in line, and the rules
 * that would run into the tint go. The scroll margin clears the sticky header,
 * and is what the page reads back to judge whether the row is in view. No
 * focus ring: the row is focused only because the app moved the reader here.
 */
export const MARKED_ROW = cn(
  "-mx-3 scroll-mt-(--legacy-topbar-clearance) rounded-md border-transparent bg-accent px-3",
  "focus:outline-none [&+li]:border-t-transparent",
);
