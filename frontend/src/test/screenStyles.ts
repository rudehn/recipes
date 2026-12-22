/**
 * A check that a screen carries nothing over from the old stylesheet.
 *
 * `styles.css` is gone, so a class it used to draw now draws nothing: one left
 * in the markup is a part that silently lost its look. These are the classes
 * its selectors named (bar the ones keyed on the design system's own markup),
 * kept so a screen's tests can say none of them is left.
 */
const RETIRED = new Set(
  `checked chosen cook cook-bar cook-body cook-checklist cook-controls cook-count cook-duration
  cook-empty cook-failed cook-ingredients cook-link cook-main cook-progress cook-resumed
  cook-scaled cook-step cook-step-head cook-tabs cook-text cook-timer cook-timer-left
  cook-timer-step cook-timers cook-title cook-wake count current description done empty-note
  glyph has-install-hint install-hint install-hint-glyph install-hint-label install-hint-text
  left list-status modal-food modal-list modal-note modal-reach modal-search name note-edit
  note-mark note-mark-wrap note-popover note-text on page page-header per planner-page
  product-image qty recipe-picker-dialog running saving sg-bar sg-frame sg-grid sg-note
  sg-radius sg-row sg-sample sg-section sg-shadow sg-swatch sg-token sg-token-name
  sg-token-text sg-token-value shell skip visually-hidden`.split(/\s+/),
);

/**
 * The sorted, distinct classes on `root`'s descendants that only the old
 * stylesheet drew.
 */
export function oldClassesIn(root: Element): string[] {
  const found = new Set<string>();
  for (const el of root.querySelectorAll("[class]")) {
    for (const name of el.classList) if (RETIRED.has(name)) found.add(name);
  }
  return [...found].sort();
}
