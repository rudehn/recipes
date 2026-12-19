import { Alert, Button, cn } from "@rudehn/ui";
import { Check, ChevronDown, Plus, RefreshCw, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
  type Ref,
} from "react";

import { api, type PlannedMeal, type RecipeSummary } from "../../api";
import { EMPTY_SEARCH, isEmpty, toFilters, type Search } from "../../recipeSearch";
import { useAppliedSearch } from "../../useAppliedSearch";
import { useLoad } from "../../useLoad";
import { RecipePhoto } from "../RecipeBits";
import { RecipeSearchBox } from "../RecipeSearchBox";
import { placedDays, startDrag, type Placing } from "./placing";
import { DETAIL, PLAIN_LIST } from "./styles";
import type { WeekPicks } from "./useWeekPicks";
import { picksLabel } from "./week";

/**
 * How many results the panel lists under its search. A narrow column is not
 * where to browse; a search that needs more than this needs another word.
 */
const RESULTS = 8;

/** A row's own small button: forty-four pixels to a finger, less to a mouse. */
const ROW_ACTION = "shrink-0 [--button-ink:var(--muted-foreground)]";

/**
 * A recipe in the panel: a button that starts placing it, dragged whole from
 * its picture, title or button alike, and what else can be done to it.
 */
function PickRow({
  recipe,
  days = [],
  pressed,
  onPress,
  onDrag,
  action,
}: {
  recipe: RecipeSummary;
  /** The days it is planned on, once it is. */
  days?: string[];
  pressed: boolean;
  onPress: () => void;
  onDrag?: (placing: Placing | null) => void;
  action: ReactNode;
}) {
  return (
    <li
      className="flex items-center gap-1"
      {...(onDrag && {
        draggable: true,
        onDragStart: (event: DragEvent) =>
          startDrag(event, { kind: "recipe", recipe }, onDrag),
      })}
    >
      <button
        type="button"
        aria-pressed={pressed}
        onClick={onPress}
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer rounded-md text-left text-foreground",
          "hover:bg-accent aria-pressed:bg-accent aria-pressed:text-accent-foreground",
          "aria-pressed:inset-ring aria-pressed:inset-ring-primary",
          "outline-ring focus-visible:outline-2 pointer-coarse:min-h-11",
        )}
      >
        {/* One element filling the whole button, since Firefox starts no drag
            of the row from a press on the button's own box. */}
        <span className="flex min-w-0 flex-1 items-center gap-2 p-1">
          {/* Not a drag of its own: the row is what is dragged. */}
          <span className="pointer-events-none w-10 shrink-0">
            <RecipePhoto recipe={recipe} decorative className="h-8 rounded-sm text-base" />
          </span>
          <span className="min-w-0">
            <span
              className={cn(
                "line-clamp-2 text-sm leading-snug break-words",
                days.length > 0 && !pressed && "text-muted-foreground",
              )}
            >
              {recipe.title}
            </span>
            {days.length > 0 && (
              <span className="block text-xs text-muted-foreground">{days.join(", ")}</span>
            )}
          </span>
        </span>
      </button>
      {action}
    </li>
  );
}

/**
 * The week's picks, beside the plan: the recipes chosen for the week, found
 * with the Recipes page's search and placed from here onto the cells.
 *
 * Choosing what to cook and putting it on a day are two jobs, and this is the
 * first of them. Pressing a pick (or a result) starts placing it, and so does
 * dragging it; the plan's cells are then the targets, and the page owns that
 * state since the cells are not ours. The search is the panel's own and not
 * the URL's: the planner's URL already carries its label filter, and a search
 * here is a passing thing.
 *
 * A suggestion still waiting is not in the list. It is shown one at a time,
 * by `suggestion` above it or on a phone's open nights.
 */
export function PicksPanel({
  picks: week,
  meals,
  placing,
  onPlacing,
  onDrag,
  suggestion,
  searchRef,
}: {
  picks: WeekPicks;
  /**
   * The week's meals, for which picks are on the plan already and on which
   * days; null until they are in.
   */
  meals: PlannedMeal[] | null;
  placing: Placing | null;
  onPlacing: (placing: Placing | null) => void;
  /**
   * Starts dragging a recipe onto the plan, or ends the drag with null. Left
   * out where nothing is dragged (a phone's sheet, over the plan it would be
   * dropped on), and the rows are then only pressed.
   */
  onDrag?: (placing: Placing | null) => void;
  /** The week's next suggestion, where the panel is what shows it. */
  suggestion?: ReactNode;
  /**
   * The search's field, for the sheet the panel opens in to give its first
   * focus to. That focus is quiet: the search waits to be typed in or
   * clicked before it opens over the picks.
   */
  searchRef?: Ref<HTMLInputElement>;
}) {
  const [search, setSearch] = useState<Search>(EMPTY_SEARCH);
  const [draft, setDraft] = useState("");
  // As on the Recipes page, the typing searches before it is entered.
  const applied = useAppliedSearch(search, draft);
  const { data: found, error: searchError } = useLoad(
    useCallback(
      async () =>
        isEmpty(applied) ? null : api.listRecipes({ ...toFilters(applied), per_page: RESULTS }),
      [applied],
    ),
  );

  const { picks, waiting } = week;
  // A suggestion is still offered with +: adding it makes it the owner's.
  const picked = new Set(picks?.filter((p) => !p.suggested).map((p) => p.recipe.id));
  const rows = (picks ?? [])
    .filter((p) => !waiting.includes(p))
    .map((pick) => ({ pick, days: placedDays(pick.recipe.id, meals ?? []) }));
  const planned = rows.filter((r) => r.days.length > 0).length;

  // Folded away until asked for, but for a pick of the owner's still to be
  // put on a day, which is what they came here to do. Not before the meals
  // are in, or it would open and close again.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? (meals !== null && planned < rows.length);
  const listId = useId();

  const isPlacing = (r: RecipeSummary) => placing?.kind === "recipe" && placing.recipe.id === r.id;
  const press = (r: RecipeSummary) =>
    onPlacing(isPlacing(r) ? null : { kind: "recipe", recipe: r });

  function add(recipeId: number) {
    setChosen(null);
    void week.add(recipeId);
  }

  // The last suggestion put on the plan takes its card, and the button just
  // pressed, with it; the focus goes on to what follows.
  const toggle = useRef<HTMLButtonElement>(null);
  const had = useRef(false);
  const has = Boolean(suggestion);
  useEffect(() => {
    if (had.current && !has && document.activeElement === document.body) toggle.current?.focus();
    had.current = has;
  }, [has]);

  return (
    <aside aria-label="Picks" className="flex flex-col">
      <RecipeSearchBox
        search={search}
        onChange={setSearch}
        draft={draft}
        onDraft={setDraft}
        // A recipe named in the suggestions is one being chosen for the week.
        onChooseRecipe={add}
        inputRef={searchRef}
        quietFocus={searchRef !== undefined}
        placeholder="Find a recipe to add"
      />
      {week.actionError && (
        <Alert variant="destructive" className="mt-2 max-w-none">
          {week.actionError}
        </Alert>
      )}

      {!isEmpty(applied) && found && (
        <>
          <ul className={cn(PLAIN_LIST, "mt-2 flex flex-col gap-1")} aria-label="Search results">
            {found.items.map((r) => (
              <PickRow
                key={r.id}
                recipe={r}
                pressed={isPlacing(r)}
                onPress={() => press(r)}
                onDrag={onDrag}
                action={
                  picked.has(r.id) ? (
                    <span
                      className="grid size-(--control-height) shrink-0 place-items-center text-success-text"
                      role="img"
                      aria-label="In this week's picks"
                      title="In this week's picks"
                    >
                      <Check className="size-4" />
                    </span>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      className={ROW_ACTION}
                      aria-label={`Add ${r.title} to picks`}
                      onClick={() => add(r.id)}
                    >
                      <Plus aria-hidden="true" />
                    </Button>
                  )
                }
              />
            ))}
          </ul>
          {found.items.length === 0 && (
            <p className={cn(DETAIL, "mt-2")}>No recipes found.</p>
          )}
        </>
      )}
      {!isEmpty(applied) && searchError && (
        <p className={cn(DETAIL, "mt-2")}>Could not search your recipes. {searchError}</p>
      )}

      {suggestion && <div className="mt-5">{suggestion}</div>}

      <div
        className={cn(
          "mt-4 flex flex-col",
          suggestion && "border-0 border-t border-solid border-border pt-3",
        )}
      >
        <h2 className="m-0 font-sans text-sm font-medium tracking-normal">
          <button
            ref={toggle}
            type="button"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setChosen(!open)}
            className={cn(
              "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md",
              "text-left text-foreground outline-ring focus-visible:outline-2",
              "pointer-coarse:text-base",
            )}
          >
            {picksLabel(rows.length, planned)}
            <ChevronDown
              aria-hidden="true"
              className={cn("size-4 shrink-0 text-muted-foreground", open && "rotate-180")}
            />
          </button>
        </h2>
        <div id={listId} hidden={!open}>
          <ul className={cn(PLAIN_LIST, "flex flex-col gap-1")} aria-label="This week's picks">
            {rows.map(({ pick, days }) => (
              <PickRow
                key={pick.id}
                recipe={pick.recipe}
                days={days}
                pressed={isPlacing(pick.recipe)}
                onPress={() => press(pick.recipe)}
                onDrag={onDrag}
                action={
                  <Button
                    variant="ghost"
                    size="icon"
                    className={ROW_ACTION}
                    aria-label={`Remove ${pick.recipe.title} from picks`}
                    onClick={() => week.remove(pick)}
                  >
                    <X aria-hidden="true" />
                  </Button>
                }
              />
            ))}
          </ul>
          {picks !== null && rows.length === 0 && (
            <p className={DETAIL}>
              Find a recipe and press + to pick it for this week, then press it to place it.
            </p>
          )}
        </div>
        {week.error && (
          <p className={DETAIL}>Could not load this week's picks. {week.error}</p>
        )}
        <SuggestButton week={week} open={rows.length > planned} />
        {week.short && (
          <p className={cn(DETAIL, "mt-1")}>
            Only {waiting.length} {waiting.length === 1 ? "dinner" : "dinners"} to suggest. Mark
            more recipes for Dinner to fill the rest.
          </p>
        )}
      </div>
    </aside>
  );
}

/** Suggests the week's dinners, or says why there is nothing to suggest. */
function SuggestButton({ week, open }: { week: WeekPicks; open: boolean }) {
  if (!week.offered) return null;
  if (week.toFill === 0) {
    return (
      <p className={cn(DETAIL, "mt-1")}>
        {open ? "Your picks cover the open nights" : "Every night has a dinner"}
      </p>
    );
  }
  const again = week.waiting.length > 0;
  return (
    <Button
      variant={again ? "ghost" : "secondary"}
      className={cn("mt-1", again && "justify-start px-0 [--button-ink:var(--primary-text)]")}
      aria-disabled={week.suggesting}
      onClick={() => !week.suggesting && void week.suggest()}
    >
      {again && <RefreshCw aria-hidden="true" />}
      {week.suggesting ? "Suggesting…" : again ? "Suggest a different week" : "Suggest dinners"}
    </Button>
  );
}
