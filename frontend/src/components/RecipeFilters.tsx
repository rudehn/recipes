import { Button, Checkbox, Menu, MenuRadioGroup, MenuRadioItem, Popover, cn } from "@rudehn/ui";
import { ChevronDown } from "lucide-react";
import { forwardRef, type ComponentPropsWithoutRef } from "react";

import type { Meal, RecipeFacets, TagCount } from "../api";
import { QUICK_MINUTES, type Search } from "../recipeSearch";

/** The Meal menu's value for no meal chosen. */
const ANY_MEAL = "any";

const MEALS: [Meal, string][] = [
  ["breakfast", "Breakfast"],
  ["lunch", "Lunch"],
  ["dinner", "Dinner"],
  ["snack", "Snack"],
];

/**
 * A filter's pill: a full tap tall at every width, and drawn in the accent
 * while it is on. The on look is the outline Button's own colours swapped,
 * so hover and the disabled look keep working from them.
 */
const PILL =
  "h-11 rounded-full px-4 aria-pressed:[--button-edge:var(--primary)] " +
  "aria-pressed:[--button-fill:var(--accent)] aria-pressed:[--button-fill-hover:var(--accent)] " +
  "aria-pressed:[--button-ink:var(--primary-text)]";

type PillProps = ComponentPropsWithoutRef<"button"> & { on: boolean };

/**
 * A Button forwarding its ref and props, so a Menu or Popover can make it
 * their trigger and still have it say whether its filter is on.
 */
const Pill = forwardRef<HTMLButtonElement, PillProps>(function Pill({ on, ...props }, ref) {
  return <Button ref={ref} variant="outline" aria-pressed={on} className={PILL} {...props} />;
});

/**
 * Every tag, in the facets' order (most searched first), with what choosing
 * it would leave. A chosen tag the facets no longer list, such as an old
 * bookmark's, is kept at the end so it can still be unchosen.
 */
function tagList(chosen: string[], facets: TagCount[]): TagCount[] {
  const listed = new Set(facets.map((tag) => tag.name));
  return [...facets, ...chosen.filter((name) => !listed.has(name)).map((name) => ({ name, count: 0 }))];
}

/**
 * The pills under the search box: a meal, the quick-to-cook limit, on sale,
 * and tags. Each is a part of the same search the box holds, so a tag or on
 * sale chosen here shows as a token there too, and the other way round.
 */
export function RecipeFilters({
  search,
  facets,
  onChange,
}: {
  search: Search;
  /**
   * Null when they failed to load: the pills that need them are left out, and
   * the Tags list says so. The page shows the pills only once the facets have
   * answered, so On sale today does not arrive late and push Tags along.
   */
  facets: RecipeFacets | null;
  onChange: (update: (search: Search) => Search) => void;
}) {
  const meal = MEALS.find(([value]) => value === search.meal);
  const quick = search.maxMinutes !== null;
  const chosen = search.tags.length;

  function toggleTag(name: string, on: boolean) {
    onChange((s) => ({
      ...s,
      tags: on ? (s.tags.includes(name) ? s.tags : [...s.tags, name]) : s.tags.filter((t) => t !== name),
    }));
  }

  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2">
      <Menu
        trigger={
          <Pill on={meal !== undefined}>
            {meal ? meal[1] : "Meal"}
            <ChevronDown aria-hidden="true" />
          </Pill>
        }
      >
        {/* Checked, so the menu says which meal is on as the pill does. */}
        <MenuRadioGroup
          value={search.meal ?? ANY_MEAL}
          onValueChange={(value) =>
            onChange((s) => ({ ...s, meal: value === ANY_MEAL ? null : value }))
          }
        >
          <MenuRadioItem value={ANY_MEAL}>Any meal</MenuRadioItem>
          {MEALS.map(([value, name]) => (
            <MenuRadioItem key={value} value={value}>
              {name}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </Menu>

      {/* Named for the limit that is on, which a bookmark can set to other
          than the quick 30, so the pill never claims a filter that is not. */}
      <Pill
        on={quick}
        onClick={() => onChange((s) => ({ ...s, maxMinutes: quick ? null : QUICK_MINUTES }))}
      >
        {search.maxMinutes ?? QUICK_MINUTES} min or less
      </Pill>

      {/* Without sale data (pricing off, or no store) there is nothing to
          filter by, so the pill is left out rather than finding nothing. */}
      {facets && facets.on_sale !== null && (
        <Pill on={search.onSale} onClick={() => onChange((s) => ({ ...s, onSale: !s.onSale }))}>
          On sale today
        </Pill>
      )}

      <Popover
        title="Tags"
        align="start"
        className="w-72"
        trigger={
          <Pill on={chosen > 0}>
            {chosen > 0 ? `Tags · ${chosen}` : "Tags"}
            <ChevronDown aria-hidden="true" />
          </Pill>
        }
      >
        <TagChoices
          tags={tagList(search.tags, facets?.tags ?? [])}
          chosen={search.tags}
          failed={facets === null}
          onToggle={toggleTag}
        />
      </Popover>
    </div>
  );
}

function TagChoices({
  tags,
  chosen,
  failed,
  onToggle,
}: {
  tags: TagCount[];
  chosen: string[];
  /** The facets did not load: the tags are unknown, not absent. */
  failed: boolean;
  onToggle: (name: string, on: boolean) => void;
}) {
  const note = failed ? "Couldn't load the tags." : tags.length === 0 ? "No tags yet." : null;
  return (
    <>
      {note && <p className="m-0 text-sm text-muted-foreground">{note}</p>}
      {/* A box can hold dozens of tags: the list scrolls inside the popover
          rather than running off the screen. Without the facets it still
          holds the chosen tags, so they can be unchosen. */}
      {tags.length > 0 && (
        <ul className={cn("m-0 -mx-1 max-h-80 list-none overflow-y-auto p-0", note && "mt-2")}>
          {tags.map(({ name, count }) => {
            const on = chosen.includes(name);
            return (
              <li key={name} className="flex items-center justify-between gap-3 px-1">
                <Checkbox
                  label={name}
                  checked={on}
                  onCheckedChange={(next) => onToggle(name, next)}
                  // Still choosable, but quiet: choosing it would leave nothing.
                  className={cn("min-w-0 flex-1 wrap-anywhere", count === 0 && !on && "text-muted-foreground")}
                />
                {!failed && <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{count}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
