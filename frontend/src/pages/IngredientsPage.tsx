import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  TextLink,
  ToggleGroup,
} from "@rudehn/ui";
import { ChevronDown, ChevronUp, CircleCheck, Merge, Package } from "lucide-react";
import { type Ref, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { api, type IngredientSummary, type MergeSuggestion, type RecipeAttention } from "../api";
import { CARD_COLUMN, CARD_LIST } from "../cardList";
import { LoadFailure } from "../components/LoadError";
import { NoteBadge } from "../components/NoteMark";
import { RecipeAttentionList } from "../components/RecipeAttentionList";
import { SectionHeading } from "../components/SectionHeading";
import { SuggestionRow } from "../components/SuggestionRow";
import { addDays, startOfWeek, toISODate } from "../dates";
import {
  LOOK_FILTER_LABELS,
  type LookFilter,
  PROBLEM_LABELS,
  byLookOrder,
  fixAction,
  lookCounts,
  matchesSearch,
  needsLook,
  problemLine,
  recipeCount,
  suggestionKey,
  summaryLine,
} from "../ingredients";
import { useAction } from "../useAction";
import { useLoad } from "../useLoad";
import { type Target, kept, neighbour, useRefocus } from "../useRefocus";

type LookBy = "ingredient" | "recipe";
const LOOK_BY_KEY = "ingredients-look-by";

/** How this device last grouped Needs a look; by ingredient until it says otherwise. */
function storedLookBy(): LookBy {
  try {
    return localStorage.getItem(LOOK_BY_KEY) === "recipe" ? "recipe" : "ingredient";
  } catch {
    return "ingredient";
  }
}

/** The line a search that finds nothing leaves in a list's place. */
const NO_MATCH = "m-0 py-8 text-center text-sm text-muted-foreground";

/** Rows Needs a look shows before "Show N more": a screen's worth, the ones to fix first. */
const LOOK_ROWS = 6;

/** Where a Needs a look row's links say they came from, so the ingredient's page can lead back. */
const FROM_LOOK = { from: "look" } as const;

const LOOK_FILTERS: readonly LookFilter[] = ["all", "no_match", "no_food", "fix_line"];

/**
 * A part's heading in the Staples card, the board's 14px medium. Its own
 * family and tracking, since the old h3 rule would set the display serif.
 */
const STAPLE_HEADING = "m-0 font-sans text-sm font-medium tracking-normal text-foreground";

/** Staples in stock the card shows before "Show all N": enough to find the usual ones at a glance. */
const STOCKED_PILLS = 10;

const MERGE_EXPLAINER =
  "Merging makes them one ingredient with one product and one food. You can unmerge from the ingredient page.";

/** This week, Monday to Sunday around today, as the backend's range: what "This week" badges mean. */
function thisWeek(): { start: string; end: string } {
  const monday = startOfWeek(new Date());
  return { start: toISODate(monday), end: toISODate(addDays(monday, 6)) };
}

/**
 * The Ingredients tab: what needs fixing first, the staples beside it.
 *
 * Fixes come first because a missing product or food costs a meal its price
 * or its calories, this week's meals soonest; the staples sit in the aside,
 * one tap from the cupboard. A search, or "Show all", reaches every other
 * ingredient, each name linking to its own page. See the spec in
 * docs/superpowers/specs/2026-12-15-redesign-design.md.
 */
export default function IngredientsPage() {
  const { data, setData, error, reload } = useLoad(
    useCallback(() => api.listIngredients(thisWeek()), []),
  );
  // One action per part of the page that writes, so each failure shows where
  // it happened; starting either clears the other's stale message.
  const staples = useAction();
  const suggestions = useAction();
  const runStaples: typeof staples.run = (write, undo) => {
    suggestions.clear();
    return staples.run(write, undo);
  };
  const runSuggestions: typeof suggestions.run = (write, undo) => {
    staples.clear();
    return suggestions.run(write, undo);
  };
  // Each staple's stock control by ingredient key: its row's In stock while
  // it is out, its pill while it is in. Pressing one moves the staple to the
  // other list, so focus is sent on to where the next press is likely.
  const stockControls = useRef(new Map<string, HTMLElement>());
  const refocus = useRefocus();
  const keepStockControl = useCallback(
    (key: string, el: HTMLElement | null) => kept(stockControls, key)(el),
    [],
  );
  const undoButton = useRef<HTMLButtonElement>(null);
  const inStockHeading = useRef<HTMLHeadingElement>(null);
  // The staple a pill just marked out of stock, which the card offers to undo
  // until the next stock action.
  const [marked, setMarked] = useState<string | null>(null);
  // A suggestion turned down leaves the list once it reloads; focus goes to
  // a neighbour's "Not the same", or to the Needs a look heading when none is left.
  const dismissButtons = useRef(new Map<string, HTMLElement>());
  const keepDismiss = useCallback((key: string, el: HTMLElement | null) => kept(dismissButtons, key)(el), []);
  const search = useRef<HTMLInputElement>(null);
  const lookHeading = useRef<HTMLHeadingElement>(null);
  const staplesHeading = useRef<HTMLHeadingElement>(null);
  const allHeading = useRef<HTMLHeadingElement>(null);
  const [params] = useSearchParams();
  // A link may ask for a part of the page ("Needs a look" from the recipe
  // box, Staples from the grocery list); All ingredients opens to be seen.
  const askedView = params.get("view");
  const [showAll, setShowAll] = useState(askedView === "all");
  const [lookBy, setLookBy] = useState<LookBy>(storedLookBy);
  const [query, setQuery] = useState("");
  // By recipe searches its own recipes in place; otherwise a search lists
  // the ingredients that match instead of the page.
  const searching = query.trim() !== "" && lookBy === "ingredient";
  const loaded = data !== null;

  // The asked-for part takes focus the first time the list loads, which is
  // when it is first drawn.
  const viewFocused = useRef(false);
  useEffect(() => {
    if (!loaded || viewFocused.current) return;
    viewFocused.current = true;
    const target = { look: lookHeading, staples: staplesHeading, all: allHeading }[askedView ?? ""];
    target?.current?.focus();
  }, [loaded, askedView]);

  // Sent here by an action that took away the page focus was on (a staple's
  // own page, once it is no longer kept): focus goes to the search box, or
  // to the part a view link names, once, then the request is dropped so a
  // reload does not repeat it.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if ((location.state as { focus?: string } | null)?.focus !== "view") return;
    if (!askedView) refocus(() => search.current);
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [location, navigate, refocus, askedView]);

  useEffect(() => {
    try {
      localStorage.setItem(LOOK_BY_KEY, lookBy);
    } catch {
      // A per-device convenience; nothing is lost if it cannot be kept.
    }
  }, [lookBy]);

  const all = data?.ingredients ?? [];
  const stapleItems = all.filter((i) => i.staple !== null);

  function showStock(key: string, in_stock: boolean) {
    setData(
      (prev) =>
        prev && {
          ...prev,
          ingredients: prev.ingredients.map((i) =>
            i.key === key && i.staple ? { ...i, staple: { ...i.staple, in_stock } } : i,
          ),
        },
    );
  }

  /**
   * Saves a staple's stock. `next` is where focus goes once the pressed
   * control has moved away, `pressed` where it goes back if the server
   * refuses, and `markedNext` the staple the Undo line names afterwards.
   */
  async function setStock(
    item: IngredientSummary,
    in_stock: boolean,
    next: Target,
    pressed: Target,
    markedNext: string | null,
  ) {
    const kept = item.staple!;
    const markedBefore = marked;
    // Moved first, as the pantry always did: a round trip before the staple
    // moves feels broken. Put back if the server disagrees, since a stock
    // that lies sends the next grocery list to the wrong section.
    refocus(next);
    showStock(item.key, in_stock);
    setMarked(markedNext);
    if (
      await runStaples(
        () => api.updatePantryItem(kept.id, { in_stock }),
        () => {
          // Only while focus is still where the move sent it: someone who
          // has moved on since keeps their place when the answer comes back.
          // Let go of it first, since a request waits while a control has focus.
          const at = document.activeElement;
          if (at instanceof HTMLElement && at === next()) {
            at.blur();
            refocus(pressed);
          }
          showStock(item.key, kept.in_stock);
          // Only if no later stock action has replaced the line since: that
          // one's Undo is still the right one to offer.
          setMarked((current) => (current === markedNext ? markedBefore : current));
        },
      )
    ) {
      reload();
    }
  }

  const controlOf = (key: string) => () => stockControls.current.get(key);

  function restock(item: IngredientSummary) {
    const out = stapleItems.filter((i) => !i.staple!.in_stock).map((i) => i.key);
    const next = neighbour(out, out.indexOf(item.key), stockControls, () => inStockHeading.current);
    void setStock(item, true, next, controlOf(item.key), null);
  }

  function runOut(item: IngredientSummary) {
    void setStock(item, false, () => undoButton.current, controlOf(item.key), item.key);
  }

  function undoRunOut(item: IngredientSummary) {
    void setStock(item, true, controlOf(item.key), () => undoButton.current, null);
  }

  async function addStaple(name: string): Promise<boolean> {
    const added = await runStaples(() => api.addPantryItem(name, true));
    if (added) reload();
    return added;
  }

  async function dismiss(suggestion: MergeSuggestion) {
    const keys = (data?.suggestions ?? []).map(suggestionKey);
    const next = neighbour(
      keys,
      keys.indexOf(suggestionKey(suggestion)),
      dismissButtons,
      () => lookHeading.current,
    );
    if (await runSuggestions(() => api.dismissSuggestion(suggestion.from_key, suggestion.to_key))) {
      refocus(next);
      reload();
    }
  }

  const found = all.filter((i) => matchesSearch(i, query));
  const recipesOf = (key: string) => all.find((i) => i.key === key)?.recipe_count ?? 0;
  const counts = lookCounts(all);

  return (
    <div>
      {/* The search ends the title's row, and takes a row of its own under
          it on a phone. */}
      <PageHeader
        className="page-header items-center phone:*:last:basis-full"
        title="Ingredients"
        actions={
          data ? (
            <Input
              ref={search}
              className="w-90 phone:w-full"
              type="search"
              // Named for what it searches: By recipe searches its recipes.
              aria-label={lookBy === "recipe" ? "Search recipes" : "Search ingredients"}
              placeholder={lookBy === "recipe" ? "Search recipes" : `Search all ${all.length} ingredients`}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          ) : undefined
        }
      />

      <div className="flex flex-col gap-5">
        {error && (
          <LoadFailure
            what="your ingredients"
            message={error}
            onRetry={reload}
            showing={data !== null}
            // No mb-4: the column's gap spaces the notice.
            className=""
          />
        )}

        {data && searching && (
          <Card as="section" aria-label="Results">
            <SectionHeading title="Results" count={found.length} />
            {found.length === 0 ? (
              <p className={NO_MATCH}>No ingredients match “{query.trim()}”.</p>
            ) : (
              <IngredientList items={found} />
            )}
          </Card>
        )}

        {data && !searching && (
          <>
            {/* On a phone one column: what needs a look, what might be the
                same, then the staples. Just past a phone, the staples' column
                gives way first, so it is never the wider of the two. */}
            <div className="grid grid-cols-[minmax(0,1fr)_min(--spacing(80),40%)] items-start gap-5 phone:grid-cols-1">
              <div className="flex min-w-0 flex-col gap-5">
                <Card as="section" aria-label="Needs a look">
                  <SectionHeading
                    headingRef={lookHeading}
                    title="Needs a look"
                    count={counts.all}
                    actions={
                      <ToggleGroup
                        label="Group by"
                        value={lookBy}
                        onValueChange={setLookBy}
                        options={[
                          { value: "ingredient", label: "By ingredient" },
                          { value: "recipe", label: "By recipe" },
                        ]}
                      />
                    }
                  />
                  {lookBy === "ingredient" ? (
                    <LookByIngredient items={all} counts={counts} />
                  ) : (
                    <LookByRecipe query={query} />
                  )}
                </Card>
                {data.suggestions.length > 0 && (
                  <Card as="section" aria-label="Might be the same">
                    <SectionHeading
                      title="Might be the same"
                      count={data.suggestions.length}
                      description={MERGE_EXPLAINER}
                    />
                    <div className={CARD_COLUMN}>
                      {suggestions.error && (
                        <Alert variant="destructive" className="max-w-none">
                          {suggestions.error}
                        </Alert>
                      )}
                      <ul className={CARD_LIST}>
                        {data.suggestions.map((s) => (
                          <SuggestionRow
                            key={suggestionKey(s)}
                            suggestion={s}
                            recipes={recipesOf(s.from_key) + recipesOf(s.to_key)}
                            merge={
                              <Button
                                variant="secondary"
                                render={
                                  <Link to={`/ingredients/${s.from_key}?merge=${encodeURIComponent(s.to_key)}`} />
                                }
                              >
                                <Merge aria-hidden="true" />
                                Merge
                              </Button>
                            }
                            dismissRef={(el) => keepDismiss(suggestionKey(s), el)}
                            onDismiss={() => dismiss(s)}
                          />
                        ))}
                      </ul>
                    </div>
                  </Card>
                )}
              </div>
              {/* The board's aside: the staples sit beside the page's work. */}
              <aside className="min-w-0">
                <StaplesCard
                  staples={stapleItems}
                  error={staples.error}
                  marked={marked}
                  headingRef={staplesHeading}
                  inStockRef={inStockHeading}
                  undoRef={undoButton}
                  keepControl={keepStockControl}
                  onRestock={restock}
                  onRunOut={runOut}
                  onUndo={undoRunOut}
                  onAdd={addStaple}
                />
              </aside>
            </div>

            {/* Each Show button stands out by its fill's inset, as a row's
                fill does, so its chevron lines up with the text above. */}
            <Button
              variant="ghost"
              className="-ms-2 self-start px-2"
              aria-expanded={showAll}
              onClick={() => setShowAll((open) => !open)}
            >
              {showAll ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
              {showAll ? "Hide all ingredients" : `Show all ${all.length} ingredients`}
            </Button>
            {showAll && (
              <Card as="section" aria-label="All ingredients">
                <SectionHeading headingRef={allHeading} title="All ingredients" count={all.length} />
                <IngredientList items={all} />
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** Every ingredient given, a row each linking to its page. */
function IngredientList({ items }: { items: IngredientSummary[] }) {
  return (
    <ul className={CARD_LIST}>
      {items.map((item) => (
        <IngredientRow key={item.key} item={item} />
      ))}
    </ul>
  );
}

/**
 * The staples, compact beside what needs a look: those out of stock first,
 * since they are on the grocery list and want buying, each with an In stock
 * to put it back; then those in stock as pills, one tap to say it ran out,
 * with an Undo for the tap that missed; then a box to add one.
 */
function StaplesCard({
  staples,
  error,
  marked,
  headingRef,
  inStockRef,
  undoRef,
  keepControl,
  onRestock,
  onRunOut,
  onUndo,
  onAdd,
}: {
  staples: IngredientSummary[];
  /** Why the last stock change or add did not go through. */
  error: string | null;
  /** The key of the staple just marked out of stock, which Undo puts back. */
  marked: string | null;
  headingRef: Ref<HTMLHeadingElement>;
  inStockRef: Ref<HTMLHeadingElement>;
  undoRef: Ref<HTMLButtonElement>;
  /** Keeps each staple's stock control by ingredient key, for focus to find it. */
  keepControl: (key: string, el: HTMLElement | null) => void;
  onRestock: (item: IngredientSummary) => void;
  onRunOut: (item: IngredientSummary) => void;
  onUndo: (item: IngredientSummary) => void;
  onAdd: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [showAll, setShowAll] = useState(false);
  const pills = useRef<HTMLUListElement>(null);
  const refocus = useRefocus();
  const outId = useId();
  const inId = useId();
  const statusId = useId();

  const out = staples.filter((i) => !i.staple!.in_stock);
  const stocked = staples.filter((i) => i.staple!.in_stock);
  const shown = showAll ? stocked : stocked.slice(0, STOCKED_PILLS);
  // Only while it is still out: a reload that finds it back in stock has nothing to undo.
  const markedItem = staples.find((i) => i.key === marked && !i.staple!.in_stock);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const typed = name.trim();
    if (!typed) return;
    if (await onAdd(typed)) setName("");
  }

  function showRest() {
    // The button goes with the press; focus goes on to the first pill it brought in.
    refocus(() => pills.current?.children[STOCKED_PILLS]?.querySelector<HTMLElement>("button"));
    setShowAll(true);
  }

  return (
    <Card as="section" aria-label="Staples" className="min-w-0">
      <SectionHeading
        headingRef={headingRef}
        title="Staples"
        description="Things you keep at home. When one runs out it goes on the grocery list."
      />
      <div className="flex flex-col gap-5">
        {error && (
          <Alert variant="destructive" className="max-w-none">
            {error}
          </Alert>
        )}

        {staples.length === 0 && (
          <EmptyState
            icon={<Package aria-hidden="true" />}
            title="No staples yet"
            description="Add the basics you always keep around, like salt, rice, or coffee."
          />
        )}

        {out.length > 0 && (
          <div className="flex flex-col gap-1">
            <StapleHeading id={outId} title="Out of stock, on the list" count={out.length} />
            <ul aria-labelledby={outId} className={CARD_LIST}>
              {out.map((item) => {
                const kept = item.staple!;
                return (
                  <li
                    key={item.key}
                    className="flex min-h-(--control-height-comfortable) items-center gap-3 py-1 first:pt-0 last:pb-0"
                  >
                    <TextLink
                      className="min-w-0 flex-1 text-sm font-medium text-foreground no-underline wrap-anywhere hover:underline"
                      render={<Link to={`/ingredients/${item.key}`} />}
                    >
                      {kept.name}
                    </TextLink>
                    <Button
                      ref={(el) => keepControl(item.key, el)}
                      variant="outline"
                      aria-label={`${kept.name}: in stock`}
                      onClick={() => onRestock(item)}
                    >
                      In stock
                    </Button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {stocked.length > 0 && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col gap-0.5">
              <StapleHeading id={inId} headingRef={inStockRef} title="In stock" count={stocked.length} />
              <p className="m-0 text-xs text-muted-foreground">Choose one when it runs out. You can undo.</p>
            </div>
            <ul ref={pills} aria-labelledby={inId} className="m-0 flex list-none flex-wrap gap-2 p-0">
              {shown.map((item) => {
                const kept = item.staple!;
                return (
                  <li key={item.key} className="min-w-0">
                    {/* Wraps a long name inside the pill rather than past the card. */}
                    <Button
                      ref={(el) => keepControl(item.key, el)}
                      variant="outline"
                      size="sm"
                      className="h-auto min-h-(--control-height-compact) max-w-full rounded-full py-1 text-start whitespace-normal wrap-anywhere"
                      aria-label={`${kept.name}: mark out of stock`}
                      onClick={() => onRunOut(item)}
                    >
                      {kept.name}
                    </Button>
                  </li>
                );
              })}
            </ul>
            {stocked.length > shown.length && (
              <Button variant="ghost" size="sm" className="-ms-2 self-start px-2" onClick={showRest}>
                <ChevronDown aria-hidden="true" />
                Show all {stocked.length}
              </Button>
            )}
          </div>
        )}

        {/* The live line stays drawn, empty and with no height, while there
            is nothing to say: a live region a screen reader already knows
            announces its text changing, where one mounted with its text is
            often not read. It shares New staple's slot in the column, so an
            empty line leaves no gap. */}
        <div className="flex flex-col">
          <div className={`flex items-center gap-3 ${markedItem ? "mb-5" : ""}`}>
            <p id={statusId} role="status" className="m-0 min-w-0 flex-1 text-sm text-foreground wrap-anywhere">
              {markedItem && `Marked ${markedItem.staple!.name} out of stock.`}
            </p>
            {markedItem && (
              // Focus lands here after a pill, so it says what it undoes.
              <Button
                ref={undoRef}
                variant="outline"
                size="sm"
                aria-describedby={statusId}
                onClick={() => onUndo(markedItem)}
              >
                Undo
              </Button>
            )}
          </div>
          <h3 className={`${STAPLE_HEADING} mb-2`}>New staple</h3>
          <form className="flex gap-2" onSubmit={submit}>
            <Input
              className="min-w-0 flex-1"
              aria-label="Add a staple"
              placeholder="Add a staple"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button type="submit" variant="secondary">
              Add
            </Button>
          </form>
        </div>
      </div>
    </Card>
  );
}

/**
 * A list's heading inside the Staples card, the board's 14px medium, its
 * count muted beside it. The In stock one takes focus when the last staple
 * out of stock is put back.
 */
function StapleHeading({
  id,
  title,
  count,
  headingRef,
}: {
  id: string;
  title: string;
  count: number;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <h3
      id={id}
      ref={headingRef}
      tabIndex={headingRef ? -1 : undefined}
      className={`${STAPLE_HEADING} outline-none`}
    >
      {title}
      {/* The space outside the count's span, where an accessible name keeps it. */}{" "}
      <span className="font-normal text-muted-foreground">{count}</span>
    </h3>
  );
}

/**
 * A row in All ingredients and Results: the name, one muted line, then a badge for
 * each problem. The whole row is the link, its hover fill and focus ring
 * reaching a little past the text, inside the card's padding. The first and
 * last rows reach into that padding by the fill's own inset, so their text
 * sits off the header and the card's edge as other cards' rows do, and the
 * fill stands as far in from the card's edge above and below as at its sides.
 */
function IngredientRow({ item }: { item: IngredientSummary }) {
  // Named by the ingredient (and its note), described by the rest: read as
  // the row's whole text, a problem the meta line also names was said twice.
  // Each part by its own id, so each is read as its own words: inline text
  // run together reads "countedno matchmight be a duplicate".
  const id = useId();
  const problemId = (problem: string) => `${id}-${problem}`;
  return (
    <li className="py-1 first:-mt-2 first:pt-0 last:-mb-2 last:pb-0">
      <Link
        to={`/ingredients/${item.key}`}
        aria-labelledby={item.note ? `${id}-name ${id}-note` : `${id}-name`}
        aria-describedby={[`${id}-meta`, ...item.problems.map(problemId)].join(" ")}
        className="-mx-2 flex flex-col gap-1 rounded-md px-2 py-2 hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring"
      >
        {/* Inline, so the note's mark follows the name's last word when a
            long name wraps, rather than standing off at the row's end. */}
        <span className="min-w-0 text-sm font-medium wrap-anywhere">
          <span id={`${id}-name`}>{item.name}</span>
          {item.note && <NoteBadge id={`${id}-note`} className="ms-1.5" />}
        </span>
        <span id={`${id}-meta`} className="text-sm text-pretty text-muted-foreground wrap-anywhere">
          {summaryLine(item)}
        </span>
        {item.problems.length > 0 && (
          <span className="flex flex-wrap gap-1.5">
            {item.problems.map((problem) => (
              <Badge key={problem} id={problemId(problem)} variant="warning">
                {PROBLEM_LABELS[problem]}
              </Badge>
            ))}
          </span>
        )}
      </Link>
    </li>
  );
}

/**
 * What needs a look, an ingredient a row, in the order to fix them: this
 * week's meals first, then the most used. A filter narrows it to one kind of
 * fix; the first rows show, and the rest wait behind "Show N more", since a
 * long list of problems reads as a wall rather than a next step.
 */
function LookByIngredient({
  items,
  counts,
}: {
  items: IngredientSummary[];
  counts: Record<LookFilter, number>;
}) {
  const [chosen, setChosen] = useState<LookFilter>("all");
  const [more, setMore] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const refocus = useRefocus();

  // Each filter starts at its first rows, as the list did.
  function choose(next: LookFilter) {
    setChosen(next);
    setMore(false);
  }
  // A filter emptied by a fix since it was chosen is no longer offered, so
  // the list shows All, and the choice is let go: kept, a later problem of
  // that kind would quietly narrow the list again.
  const filter = counts[chosen] === 0 ? "all" : chosen;
  useEffect(() => {
    if (filter !== chosen) choose("all");
  }, [filter, chosen]);

  if (counts.all === 0) {
    return (
      <EmptyState
        icon={<CircleCheck aria-hidden="true" />}
        title="Nothing needs a look"
        description="Every ingredient has a product, a food and a recipe line that reads right."
      />
    );
  }

  const rows = items
    .filter((i) => needsLook(i) && (filter === "all" || i.problems.includes(filter)))
    .sort(byLookOrder);
  const shown = more ? rows : rows.slice(0, LOOK_ROWS);

  function showMore() {
    // The button goes with the press; focus goes on to the first row it brought in.
    refocus(() => list.current?.children[LOOK_ROWS]?.querySelector<HTMLElement>("a"));
    setMore(true);
  }

  // A container, so a row's layout follows the card's width: beside the
  // staples a window just past a phone's leaves the card a phone's width.
  return (
    <div className="@container flex flex-col gap-3">
      {/* The track is a control's height, which wrapped filters fall out of
          on a narrow card: it grows by a row instead, each filter keeping
          its own height. */}
      <ToggleGroup
        label="Show"
        size="sm"
        className="h-auto flex-wrap *:h-(--control-height-compact)"
        value={filter}
        onValueChange={choose}
        options={LOOK_FILTERS.filter((f) => f === "all" || counts[f] > 0).map((f) => ({
          value: f,
          label: `${LOOK_FILTER_LABELS[f]} ${counts[f]}`,
        }))}
      />
      <p className="m-0 text-xs text-muted-foreground">
        This week's meals first, then by how many recipes use it.
      </p>
      <ul ref={list} className={CARD_LIST}>
        {shown.map((item) => (
          <LookRow key={item.key} item={item} />
        ))}
      </ul>
      {rows.length > shown.length && (
        <Button variant="ghost" className="-ms-2 self-start px-2" onClick={showMore}>
          <ChevronDown aria-hidden="true" />
          Show {rows.length - shown.length} more
        </Button>
      )}
    </div>
  );
}

/**
 * One ingredient that needs a look: its name and what is wrong, how many
 * recipes use it and whether this week's do, then the fix. The fix's name
 * says whose it is, since a column of "Pick a food" reads the same for each.
 */
function LookRow({ item }: { item: IngredientSummary }) {
  const to = `/ingredients/${item.key}`;
  const action = fixAction(item);
  return (
    // Narrow, one column; wider, the count under the text and the fix beside
    // both; wide, the board's three columns. Every part is placed: one left
    // to flow takes the first cell the placed ones leave.
    <li className="grid grid-cols-1 items-center gap-2 py-3 first:pt-0 last:pb-0 @md:grid-cols-[minmax(0,1fr)_auto] @md:gap-x-4 @md:gap-y-1 @2xl:grid-cols-[minmax(0,1fr)_--spacing(50)_--spacing(35)] @2xl:gap-4">
      <div className="flex min-w-0 flex-col gap-0.5 @md:col-start-1 @md:row-start-1">
        {/* Inline, so the note's mark follows the name's last word when a
            long name wraps. */}
        <span className="min-w-0 wrap-anywhere">
          <TextLink
            className="font-medium text-foreground no-underline hover:underline"
            render={<Link to={to} state={FROM_LOOK} />}
          >
            {item.name}
          </TextLink>
          {item.note && <NoteBadge className="ms-1.5" />}
        </span>
        <span className="text-sm text-pretty text-muted-foreground">{problemLine(item)}</span>
      </div>
      <div className="flex flex-col items-start gap-1 @md:col-start-1 @md:row-start-2 @md:flex-row @md:items-center @md:gap-2 @2xl:col-start-2 @2xl:row-start-1 @2xl:flex-col @2xl:items-start @2xl:gap-1">
        <span className="text-sm text-muted-foreground">{recipeCount(item.recipe_count)}</span>
        {item.planned_recipes.length > 0 && <Badge variant="info">This week</Badge>}
      </div>
      <Button
        variant="secondary"
        className="justify-self-start @md:col-start-2 @md:row-span-2 @md:row-start-1 @md:justify-self-end @2xl:col-start-3 @2xl:row-span-1"
        aria-label={`${action} for ${item.name}`}
        render={<Link to={to} state={FROM_LOOK} />}
      >
        {action}
      </Button>
    </li>
  );
}

/** Whether a recipe's entry has the search's words in its title or in a line's name. */
function entryMatches(entry: RecipeAttention, needle: string): boolean {
  return (
    entry.recipe.title.toLowerCase().includes(needle) ||
    entry.issues.some((issue) => issue.name.toLowerCase().includes(needle))
  );
}

/**
 * The same problems as the other grouping, gathered by recipe so a recipe's
 * lines can be fixed in one sitting. Loaded only when asked for, since the
 * ingredient grouping never needs it. The page's search narrows it to the
 * recipes it names.
 */
function LookByRecipe({ query }: { query: string }) {
  const { data, error, reload } = useLoad(useCallback(() => api.recipesAttention(), []));
  if (error) {
    return (
      <LoadFailure
        what="what needs a look"
        message={error}
        onRetry={reload}
        showing={data !== null}
        // No mb-4: nothing follows it in the card.
        className=""
      />
    );
  }
  if (!data) return null;

  const needle = query.trim().toLowerCase();
  const shown = needle ? data.filter((entry) => entryMatches(entry, needle)) : data;
  if (shown.length === 0) {
    if (needle) return <p className={NO_MATCH}>No recipes match “{query.trim()}”.</p>;
    return (
      <EmptyState
        icon={<CircleCheck aria-hidden="true" />}
        title="Nothing needs a look"
        description="Every recipe's lines read right."
      />
    );
  }
  // The recipes' own cards, stacked in this one's column.
  return (
    <div className="flex flex-col gap-4">
      <RecipeAttentionList entries={shown} />
    </div>
  );
}
