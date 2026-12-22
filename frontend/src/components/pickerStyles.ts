import { cn } from "@rudehn/ui";

/**
 * Classes the dialogs that pick one thing from a searched list share: the
 * recipe, food, product and merge pickers.
 */

/**
 * The search above the list. The Dialog's body scrolls as a whole, so the
 * search is held at its top and covers the rows scrolling under it, on the
 * dialog's own ground. It reaches up over the body's 4px top padding, so no row
 * shows above it while it is held and the field's focus ring is drawn on the
 * search's own ground.
 */
export const PICKER_SEARCH = "sticky -top-1 z-1 bg-popover pt-1 pb-3 first:-mt-1";

/**
 * The rows reach past the body's edges by their own padding, so their words
 * line up with the title and the search, and a row's hover reaches nearer the
 * dialog's edge.
 */
export const PICKER_LIST = "-mx-2.5";

/** A note among the list's rows, such as "No recipes found.", inset like a row. */
export const PICKER_NOTE = "px-2.5 py-2 text-sm text-muted-foreground";

/**
 * A food, product or ingredient to choose, with the figure that tells two
 * similar descriptions apart at its end. With a picture the row centres on it
 * instead of on the text's baseline.
 */
export const PICKER_ROW = cn(
  "flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-md px-2.5 py-2 text-left",
  "text-foreground no-underline outline-ring hover:bg-accent focus-visible:outline-2 has-[img]:items-center",
);

/** The chosen row: bolder, with a bar down its leading edge. */
export const PICKER_CHOSEN = "font-semibold shadow-[inset_3px_0_0_var(--color-primary)]";

/** Not a food or product at all: the way to say none applies, or to go elsewhere. */
export const PICKER_SKIP = cn(PICKER_ROW, "text-sm text-muted-foreground pointer-coarse:text-base");

/** The row's description, which takes the room and wraps anywhere. */
export const PICKER_DESCRIPTION = "min-w-0 flex-1 wrap-anywhere";

/** The row's figure: kcal per 100 g, or a price. */
export const PICKER_FIGURE = "text-sm whitespace-nowrap text-muted-foreground";
