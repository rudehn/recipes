/** What Home's cards share of their look. */

import { cn } from "@rudehn/ui";

/** A muted line of a card. */
export const LINE = "m-0 text-sm text-pretty text-muted-foreground";

/** A section's title, in the app's face: the old heading rule would set the serif. */
export const TITLE = "m-0 font-sans text-xl font-semibold tracking-normal text-foreground";

/**
 * A link inside a line of text. Its hit area reaches past the words, so it is
 * a full touch target without setting the lines apart. On touch its 16px would
 * jar in the middle of smaller text, so there it takes a line of its own.
 */
export const INLINE_LINK = cn(
  "relative inline-block after:absolute after:-inset-3 after:content-['']",
  "pointer-coarse:block pointer-coarse:w-fit pointer-coarse:text-base",
);

/** The dots of a joined line held to the words before them, so no wrapped line starts with one. */
export const holdDots = (line: string) => line.replaceAll(" · ", "\u00a0· ");

/** A link standing on its own, as tall as a control. */
export const LONE_LINK = cn(
  "inline-flex min-h-(--control-height-comfortable) items-center text-sm font-medium",
  "pointer-coarse:text-base",
);
