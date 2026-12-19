/** What the Groceries page's parts share of their look. */

import { cn } from "@rudehn/ui";

/** A small muted line: what a line is for, its product, why it is doubtful. */
export const DETAIL = "m-0 text-xs text-muted-foreground";

/** A list with the browser's own box taken off it. */
export const PLAIN_LIST = "m-0 list-none p-0";

/** A row of a list in a card or a dialog, ruled off from the one above. */
export const RULED = "border-0 border-t border-solid border-muted first:border-t-0";

/**
 * A button that reads as a link in a line of small text. Its hit area reaches
 * past the words, so it is a full touch target without setting the lines apart.
 */
export const TEXT_BUTTON = cn(
  "relative rounded-sm text-primary-text underline underline-offset-2",
  "after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-['']",
  "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
);

/** A phone's band runs edge to edge, with the page's gutters inside it. */
export const BAND = "pr-(--legacy-page-gutter-right) pl-(--legacy-page-gutter-left)";

/** The id of a line's Have it button, for the focus to come back to after an undo. */
export const haveItId = (key: string) => `have-it-${key}`;

/** The id of a line's product button, for the same reason. */
export const productId = (key: string) => `product-${key}`;
