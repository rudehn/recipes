/** Classes the recipe form's parts share. */

/**
 * On a phone, a field or notice scrolled to stops a step clear of the tab bar along the
 * bottom (its home-indicator inset included), not flush with it: the detail page's margin,
 * with one 16px step more.
 */
export const FORM_ABOVE_TAB_BAR =
  "phone:scroll-mb-[calc(var(--tab-bar-height)+--spacing(4)+env(safe-area-inset-bottom))]";
