# Recipes onto the shared design system

## Intent

Recipes drops its own look and moves onto the shared design system (`@rudehn/tokens`, `@rudehn/ui`, `@rudehn/eslint-plugin`, published 0.1.0 from `rudehn/design-system`).
The owner wants a complete refresh of the colouring, in blues, and one look across all their web apps (recipes, wine, financial-dashboard, real-estate-viewer).
The design system was designed from the ground up; recipes adapts to it, not the other way round.
Recipes is the first app to move, so it also proves the system and the setup guide on a real app.

## Goals

- Every screen ends on design-system tokens (colour, type, spacing, radius, density) and on `@rudehn/ui` components.
- No raw colour or palette step in recipes code, enforced by `@rudehn/eslint-plugin`.
- The design system gains the general pieces recipes needs and the other apps also need: Combobox, Chip, Stepper, Select, Checkbox, RadioGroup, Tabs, Menu, Popover.
- When done, `src/styles.css`, `scripts/check-tokens.mjs` and the Styleguide page are gone.
- The app stays shippable after every step.

## Non-goals

- No change to what any screen does: same features, same routes, same data, same backend.
- Not migrating wine, financial-dashboard or real-estate-viewer; they come later.
- Not redesigning layouts beyond what the new components and tokens imply.
  A screen keeps its structure (the week grid, the Picks panel, the cook view, the tab bar); its look changes.
- Superseded for the screens the redesign covers: see `2026-12-15-redesign-design.md`.

## Anti-goals

- A screen that loses behaviour it has today, including the phone-specific behaviour the current stylesheet encodes (see Constraints).
- Recipes-only one-off styling that re-creates a design-system component instead of using it.
- Raw values written in to "match the old look".

## Constraints

- Recipes frontend: React 18.3, Vite 7, react-router 6, npm (`package-lock.json`), Vitest + Testing Library, PWA (manifest, wake lock, installability).
  `@rudehn/ui` supports React 18.3 (tested in its CI).
- Moves to Tailwind v4 via `@tailwindcss/vite`, set up exactly as the design-system README says.
- Packages are private on GitHub Packages.
  - Local: the `@rudehn` scope line plus a user-level token, per the README.
  - GitHub Actions (`.github/workflows/build-images.yml`): `setup-node` with `registry-url` and `scope`, and a token with `read:packages` for `npm ci`.
  - Docker build (`frontend/Dockerfile`, `npm ci` in the build stage): the token comes in as a BuildKit secret mount, never as a build arg or layer content.
- Phone behaviour the current stylesheet and its tests pin, which must survive:
  - Form controls are at least 16px text on touch devices (`(pointer: coarse)`), or iOS Safari zooms the page on focus (`src/styles.test.ts`).
    The design system's default control text is 14px, so this is a design-system fix (see Design system additions), not a recipes override.
  - The layout breakpoints in `src/layout.ts` (phone width, week grid fit, Picks panel beside the grid) and their tests in `src/layout.test.ts`.
  - The phone tab bar and its height token.
  The tab bar stays recipes-only (the design system has no tab bar), so its height stays a recipes theme value, declared with the app's Tailwind `@theme`.
- The old and new styles cannot simply coexist:
  - The old stylesheet's variables share names with the new theme but mean other things (`--muted`, `--accent`, `--ring`, `--radius-sm`, `--radius-md`, `--font-mono`, `--leading-*`).
  - Tailwind's preflight resets element styles the old CSS relies on (16 element-level rules).
- Recipes repo conventions: work on a branch, merged by pull request; domain words from `CONTEXT.md`.

## Approaches

1. **Controls first, then screens (chosen).**
   First the 11 shared components in `src/components/ui` switch to `@rudehn/ui`, so every control across the app changes at once.
   Then each screen's own layout moves from the stylesheet to Tailwind, one screen per release.
   Trade-off: for a while blue controls sit on the old cream-and-brown layouts; the owner said a mixed look in between is fine.
2. Screen by screen, end to end: each release converts one screen fully.
   Rejected: the same control looks different by page, and two versions of every shared component live until the last screen.
3. One big branch, switched in one release.
   Rejected: huge to review and drifts from `main` while other recipes work continues; the owner is fine with a mixed look, so it buys little.

## Design

### Phase 0: groundwork (one release, no visible change)

- Install the three packages, Tailwind v4, `@fontsource-variable/ibm-plex-sans`, `@fontsource/ibm-plex-mono`, `lucide-react`.
- Rename every old stylesheet variable to a `--legacy-` prefix, mechanically, so it cannot collide with the theme.
- Load the theme and Tailwind without its preflight while old screens remain (import `tailwindcss/theme` and `tailwindcss/utilities`, not `tailwindcss`), so old screens render exactly as before.
  Preflight is turned on in the last phase, once no old rule depends on browser defaults.
- Wrap the app root in `LucideProvider strokeWidth={ICON_STROKE}`.
- Add `@rudehn/eslint-plugin` next to `check-tokens.mjs`; both run until the stylesheet is gone.
- Auth wiring for local, GitHub Actions and Docker builds.
- Done when: the app looks identical, all tests pass, the Docker image builds in CI.

### Design system additions (design-system repo, release 0.2.0, before Phase 1)

This is its own plan in the design-system repo, released as 0.2.0 before recipes Phase 1 starts.
Recipes only ever installs published versions, never a local link, so every recipes release runs on what the other apps will get.
Phase 0 may run before 0.2.0 is out, since it changes nothing visible.

- **Combobox**, on Base UI's Combobox: a text field with a dropdown of suggestions, optional group headings, keyboard navigation, the typed letters highlighted in each option, and an optional multiple mode where picks are shown as removable chips inside the field.
  It replaces recipes' TagInput directly, and is what RecipeSearchBox is rebuilt on.
  Wine's downshift Combobox (with its chip mode) is the other known consumer; its props are a useful reference.
- **Chip**: a removable token (label plus a remove button), used by Combobox's multiple mode and standalone for applied filters.
  Recipes' static `Chip` (a time, a serving count, a tag) becomes `Badge`, not this.
- **Stepper**: a minus, value, plus quantity control with min, max and step, the value readable and editable, buttons disabled at the bounds.
  It replaces recipes' CartStepper.
- **Select**, on Base UI's Select: replaces the native `<select>` in PasteToCart, GroceryPage and RecipesPage.
- **Checkbox**, on Base UI's Checkbox (with an indeterminate state): replaces the native checkboxes in the planner label checklist and filter, Cook mode, Grocery and the recipe form.
- **RadioGroup**, on Base UI's Radio: replaces the native radios in MergeDialog.
- **Tabs**, on Base UI's Tabs: replaces the hand-built tablists in Cook mode and recipe search.
- **Menu**, on Base UI's Menu: replaces the planner's MealMenu popup.
- **Popover**, on Base UI's Popover: replaces the hand-built popovers in NoteMark and PlanCell.
- A native `type="date"` input stays a plain `Input`.
- **Touch control size**: under `(pointer: coarse)`, `--control-font-size` is at least 16px at every density, with a test, so no app zooms on iOS.
- Each gets Storybook stories, visual baselines, unit tests and a changeset, through that repo's normal review.

### Phase 1: shared controls (one release)

Each recipes component in `src/components/ui` is replaced by the design-system one, and its callers updated; the local file is deleted.

| Recipes | Design system |
|---|---|
| Button, IconButton, LinkButton | Button (LinkButton via `render` with a router Link) |
| Field, FieldRow | Field (FieldRow stays a small recipes layout helper if still needed) |
| Modal | Dialog, DialogClose |
| Banner | Alert |
| Panel | Card |
| Segmented | ToggleGroup |
| Switch | Switch |
| PageHead, Toolbar | PageHeader, Toolbar |
| EmptyState | EmptyState |
| Chip, Chips | Badge (Chips stays a recipes layout helper) |

- Other recipes components that render their own buttons, inputs or dialogs (for example MergeDialog, LineFixer, PasteToCart) switch to the design-system controls in this phase too.
- Old CSS rules for the replaced components are deleted in the same release.

### Phases 2 onward: one screen per release

Each screen's layout moves from `styles.css` to Tailwind classes built from tokens, and its rules leave the stylesheet.
Suggested order, smallest and least-used first so the pattern settles before the big screens:

1. Settings
2. Ingredients and ingredient detail
3. Recipes list and recipe search (search box rebuilt on Combobox)
4. Recipe detail
5. Recipe form (TagInput replaced by Combobox)
6. Grocery (CartStepper replaced by Stepper)
7. Planner (week grid, Picks panel, meal sheet)
8. Cook mode
9. The app shell: header, phone tab bar, page frame

### Last phase: cleanup

- Delete `src/styles.css`, `scripts/check-tokens.mjs`, the Styleguide page and route.
- Turn Tailwind's preflight on and fix anything it exposes.
- `src/styles.test.ts` is deleted: the touch control size is tested in the design system (comfortable density is already 16px), and the layout breakpoints stay pinned in `src/layout.test.ts` against the values the new classes read.
- PWA colours: `theme-color` meta tags and `manifest.source.json` background and theme colours come from the `background` token for light and dark, written at build time from `@rudehn/tokens` (`resolveColor`), never copied by hand.

### Density and theme

- Default density across the app.
- Cook mode sets `data-density="comfortable"` on its page root on every device, because it is read from across the counter on a phone or a laptop.
- Light and dark follow the operating system, as today; no theme switch is added.

### Verification for every release

- Unit tests, lint (both checks while both exist), typecheck and build pass.
- The changed screens are checked in a real browser at a phone width and a desktop width, in light and dark, and anything that looks off is fixed before the release.
  The design system's Storybook is the reference for every control; screens are judged for alignment, spacing and contrast built from tokens.
  Blue controls on not-yet-moved old layouts are an accepted in-between state.
- Tests that query old class names are updated to query roles or labels instead, not new class names.
  The markup changes Base UI brings (portalled dialogs and popups, ARIA roles) are accepted; tests follow them.

## Decided by the owner

- Recipes adapts to the design system; nothing is ported from recipes' look.
- Blue palette, Tailwind v4, Base UI, as built.
- Controls first, then screens (approach 1); a mixed look in between is fine.
- Combobox, Chip, Stepper, Select, Checkbox, RadioGroup, Tabs, Menu and Popover join the design system first; recipes keeps only recipes-specific logic and layout.
- Cook mode is used on phones and laptops.

## Calls made by the designer (open to correction)

- Default density for the app, comfortable for Cook mode on every device.
- The screen order above.
- Preflight off until the last phase.
- iOS 16px control text fixed in the design system for every app.
- Static recipes chips become Badge.
- Two plans: design system 0.2.0 first, then the recipes migration; recipes installs published versions only.
- The tab bar height stays a recipes theme value.
- PWA colours generated from tokens at build time.

## Left to the builder

- Exact Tailwind classes per screen, within the tokens.
- Whether FieldRow and Chips survive as recipes helpers or dissolve into Tailwind layout classes.
- How each screen's old CSS rules are found and removed (grep by class, or a coverage tool).
