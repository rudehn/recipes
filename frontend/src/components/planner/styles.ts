/** What the Plan page's parts share of their look. */

import { cn } from "@rudehn/ui";

/** A small muted line. */
export const DETAIL = "m-0 text-xs text-muted-foreground";

/** A list with the browser's own box taken off it. */
export const PLAIN_LIST = "m-0 list-none p-0";

/** The small name over or beside a set of choices. */
export const KEY = "m-0 font-sans text-sm font-medium tracking-normal text-muted-foreground";

const FOCUS = "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2";

/** A choice that is on or off: a day, a meal, a label. */
export const CHOICE = cn(
  "inline-flex min-h-(--control-height) cursor-pointer items-center justify-center rounded-md px-3",
  "border border-solid border-input bg-card text-sm font-medium text-foreground",
  "pointer-coarse:min-h-11 hover:bg-secondary-hover",
  "aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground",
  FOCUS,
);

/** A row of a short list of choices, as wide as what holds it. */
export const CHOICE_ROW = cn(
  "flex min-h-(--control-height) w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1.5",
  "text-left text-sm text-foreground pointer-coarse:min-h-11 pointer-coarse:text-base",
  "enabled:hover:bg-accent disabled:cursor-default disabled:text-muted-foreground",
  FOCUS,
);

/**
 * A meal's title as a link. Hyphenated where a dictionary would, as a day's
 * column is narrower than some words; break-words is for one no dictionary
 * knows, and never breaks a word that would have fit.
 */
export const MEAL_LINK = cn(
  "rounded-sm text-foreground no-underline hyphens-auto break-words hover:underline",
  FOCUS,
);
