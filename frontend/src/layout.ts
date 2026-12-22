/**
 * The widths the app changes shape at.
 *
 * A media query cannot read a custom property, so these numbers are written
 * out in styles.css, and in app.css as the phone: variant, as well - the one
 * duplication the token layer cannot remove. layout.test.ts reads those files
 * and fails if they drift: state it twice, then make disagreement loud.
 *
 * More than one, because they answer different questions. PHONE is "does
 * this have a thumb and no room" - it moves navigation to the bottom of the
 * screen and stops iOS zooming the page on a focused field. WEEK_GRID is
 * "does a week fit across": the planner's panel beside seven days wide enough
 * for a meal's title. Below it the planner's week is a list of days instead,
 * which a tablet wants as much as a phone does, and Home's and the Groceries
 * page's columns stack.
 */

/** Below this the app is laid out for a thumb. */
export const PHONE = 720;

/** Below this a week no longer fits across beside another column. */
export const WEEK_GRID = 1140;

/**
 * Below this cook mode shows the steps or the ingredients, one at a time:
 * beside each other they leave the names a word to a line. A tablet on its
 * side has both; held upright, it has the phone's tabs.
 */
export const COOK_COLUMNS = 960;

/** As a media query string, for useMediaQuery. */
export const below = (width: number) => `(max-width: ${width}px)`;
