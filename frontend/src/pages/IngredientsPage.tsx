import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  PageHeader,
  Switch,
  TextLink,
  ToggleGroup,
} from "@rudehn/ui";
import { ChevronDown, ChevronUp, CircleCheck, Merge, Package } from "lucide-react";
import { type ReactNode, type Ref, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { api, type IngredientSummary, type MergeSuggestion } from "../api";
import { CARD_COLUMN, CARD_LIST } from "../cardList";
import { LoadFailure } from "../components/LoadError";
import { NoteBadge } from "../components/NoteMark";
import { RecipeAttentionList } from "../components/RecipeAttentionList";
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
import { kept, neighbour, useRefocus } from "../useRefocus";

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
  // A staple's switch moves to the other group's card when it flips, which
  // remounts it; focus follows it there, and back again if the server refuses.
  const switches = useRef(new Map<string, HTMLElement>());
  const refocus = useRefocus();
  const keepSwitch = useCallback((key: string, el: HTMLElement | null) => kept(switches, key)(el), []);
  // A suggestion turned down leaves the list once it reloads; focus goes to
  // a neighbour's "Not the same", or to the Needs a look heading when none is left.
  const dismissButtons = useRef(new Map<string, HTMLElement>());
  const keepDismiss = useCallback((key: string, el: HTMLElement | null) => kept(dismissButtons, key)(el), []);
  const search = useRef<HTMLInputElement>(null);
  const lookHeading = useRef<HTMLHeadingElement>(null);
  const staplesHeading = useRef<HTMLHeadingElement>(null);
  const allHeading = useRef<HTMLHeadingElement>(null);
  const staplesId = useId();
  const [params] = useSearchParams();
  // A link may ask for a part of the page ("Needs a look" from the recipe
  // box, Staples from the grocery list); All ingredients opens to be seen.
  const askedView = params.get("view");
  const [showAll, setShowAll] = useState(askedView === "all");
  const [lookBy, setLookBy] = useState<LookBy>(storedLookBy);
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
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

  async function setStock(item: IngredientSummary, in_stock: boolean) {
    const kept = item.staple!;
    // Flipped first, as the pantry always did: the switch is the whole
    // interaction, and a round trip before it moves feels broken. Put back
    // if the server disagrees, since a switch that lies sends the next
    // grocery list to the wrong section.
    const switchOf = () => switches.current.get(item.key);
    refocus(switchOf);
    showStock(item.key, in_stock);
    if (
      await runStaples(
        () => api.updatePantryItem(kept.id, { in_stock }),
        () => {
          // Only while the switch still has focus: someone who has moved on
          // since keeps their place when the answer comes back.
          if (switchOf() === document.activeElement) refocus(switchOf);
          showStock(item.key, kept.in_stock);
        },
      )
    ) {
      reload();
    }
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
              aria-label="Search ingredients"
              placeholder={`Search all ${all.length} ingredients`}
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
                same, then the staples. */}
            <div className="grid grid-cols-[minmax(0,1fr)_--spacing(80)] items-start gap-5 phone:grid-cols-1">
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
                    <LookByRecipe />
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
                            merge={
                              <Button
                                variant="secondary"
                                size="sm"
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
              <aside aria-labelledby={staplesId} className="flex min-w-0 flex-col gap-4">
                <h2
                  id={staplesId}
                  ref={staplesHeading}
                  tabIndex={-1}
                  className="m-0 text-xl font-semibold tracking-tight text-foreground outline-none"
                >
                  Staples
                </h2>
                <StaplesView
                  staples={stapleItems}
                  error={staples.error}
                  keepSwitch={keepSwitch}
                  onToggle={setStock}
                  onAdd={addStaple}
                />
              </aside>
            </div>

            <Button
              variant="ghost"
              className="self-start"
              aria-expanded={showAll}
              onClick={() => setShowAll((open) => !open)}
            >
              {showAll ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
              Show all {all.length} ingredients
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

/**
 * A card's header with its count muted beside the title, which CardHeader's
 * string title cannot hold. The heading takes focus when a link or an action
 * sends it there, so it can be given a ref.
 */
function SectionHeading({
  title,
  count,
  description,
  actions,
  headingRef,
}: {
  title: string;
  count?: number;
  description?: string;
  actions?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  return (
    <div
      className={`mb-4 flex flex-wrap justify-between gap-x-4 gap-y-2 ${
        description === undefined ? "min-h-(--control-height) items-center" : "items-start"
      }`}
    >
      <div className="flex min-w-0 flex-col gap-1">
        <h2
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className="m-0 text-xl font-semibold tracking-tight text-foreground wrap-anywhere outline-none"
        >
          {title}
          {/* The space outside the count's span, where an accessible name keeps it. */}
          {count !== undefined && (
            <>
              {" "}
              <span className="font-normal text-muted-foreground">{count}</span>
            </>
          )}
        </h2>
        {description !== undefined && (
          <p className="m-0 text-sm text-pretty text-muted-foreground">{description}</p>
        )}
      </div>
      {actions}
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

function StaplesView({
  staples,
  error,
  keepSwitch,
  onToggle,
  onAdd,
}: {
  staples: IngredientSummary[];
  /** Why the last switch or add did not go through. */
  error: string | null;
  /** Keeps each staple's switch by ingredient key, for focus to follow it between groups. */
  keepSwitch: (key: string, el: HTMLElement | null) => void;
  onToggle: (item: IngredientSummary, inStock: boolean) => void;
  onAdd: (name: string) => Promise<boolean>;
}) {
  const [name, setName] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const typed = name.trim();
    if (!typed) return;
    if (await onAdd(typed)) setName("");
  }

  return (
    <>
      {error && (
        <Alert variant="destructive" className="max-w-none">
          {error}
        </Alert>
      )}

      <p className="m-0 text-sm text-pretty text-muted-foreground">
        Staples you always keep on hand. One that runs out goes on the grocery list by itself, and
        one in stock is set aside when a recipe calls for it - with the amount, so you can still
        buy more.
      </p>

      <form className="flex gap-2" onSubmit={submit}>
        <Input
          className="min-w-0 flex-1"
          aria-label="Add a staple"
          placeholder="Add a staple, e.g. olive oil"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="primary">
          Add
        </Button>
      </form>

      {staples.length === 0 && (
        <EmptyState
          icon={<Package aria-hidden="true" />}
          title="No staples yet"
          description="Add the basics you always keep around, like salt, rice, or coffee."
        />
      )}

      <StapleGroup
        title="To restock"
        items={staples.filter((i) => !i.staple!.in_stock)}
        keepSwitch={keepSwitch}
        onToggle={onToggle}
      />
      <StapleGroup
        title="In stock"
        items={staples.filter((i) => i.staple!.in_stock)}
        keepSwitch={keepSwitch}
        onToggle={onToggle}
      />
    </>
  );
}

function StapleGroup({
  title,
  items,
  keepSwitch,
  onToggle,
}: {
  title: string;
  items: IngredientSummary[];
  keepSwitch: (key: string, el: HTMLElement | null) => void;
  onToggle: (item: IngredientSummary, inStock: boolean) => void;
}) {
  if (items.length === 0) return null;
  return (
    <Card as="section" aria-label={title}>
      <CardHeader title={title} />
      <ul className={CARD_LIST}>
        {items.map((item) => {
          const kept = item.staple!;
          return (
            <li key={item.key} className="flex items-center gap-4 py-2 first:pt-0 last:pb-0">
              {/* Reads as a list of things in the cupboard: quiet until it is
                  pointed at, and muted once it has run out. */}
              <TextLink
                className={`min-w-0 flex-1 text-sm font-medium no-underline wrap-anywhere hover:underline ${
                  kept.in_stock ? "text-foreground" : "text-muted-foreground"
                }`}
                render={<Link to={`/ingredients/${item.key}`} />}
              >
                {kept.name}
              </TextLink>
              <Switch
                ref={(el) => keepSwitch(item.key, el)}
                label="In stock"
                aria-label={`${kept.name} in stock`}
                checked={kept.in_stock}
                onCheckedChange={(checked) => onToggle(item, checked)}
              />
            </li>
          );
        })}
      </ul>
    </Card>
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
  const [filter, setFilter] = useState<LookFilter>("all");
  const [more, setMore] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  const refocus = useRefocus();

  if (counts.all === 0) {
    return (
      <EmptyState
        icon={<CircleCheck aria-hidden="true" />}
        title="Nothing needs a look"
        description="Every ingredient has a product, a food and a recipe line that reads right."
      />
    );
  }

  // A filter emptied by a fix since it was chosen is no longer offered; All stands in.
  const active = counts[filter] > 0 ? filter : "all";
  const rows = items
    .filter((i) => needsLook(i) && (active === "all" || i.problems.includes(active)))
    .sort(byLookOrder);
  const shown = more ? rows : rows.slice(0, LOOK_ROWS);

  function showMore() {
    // The button goes with the press; focus goes on to the first row it brought in.
    refocus(() => list.current?.children[LOOK_ROWS]?.querySelector<HTMLElement>("a"));
    setMore(true);
  }

  return (
    <div className="flex flex-col gap-3">
      <ToggleGroup
        label="Show"
        size="sm"
        className="flex-wrap"
        value={active}
        onValueChange={setFilter}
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
        <Button variant="ghost" className="self-start" onClick={showMore}>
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
    <li className="grid grid-cols-[minmax(0,1fr)_--spacing(50)_--spacing(35)] items-center gap-4 py-3 first:pt-0 last:pb-0 phone:grid-cols-1 phone:gap-2">
      <div className="flex min-w-0 flex-col gap-0.5">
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
      <div className="flex flex-col items-start gap-1">
        <span className="text-sm text-muted-foreground">{recipeCount(item.recipe_count)}</span>
        {item.planned_recipes.length > 0 && <Badge variant="info">This week</Badge>}
      </div>
      <Button
        variant="secondary"
        className="justify-self-end phone:justify-self-start"
        aria-label={`${action} for ${item.name}`}
        render={<Link to={to} state={FROM_LOOK} />}
      >
        {action}
      </Button>
    </li>
  );
}

/**
 * The same problems as the other grouping, gathered by recipe so a recipe's
 * lines can be fixed in one sitting. Loaded only when asked for, since the
 * ingredient grouping never needs it.
 */
function LookByRecipe() {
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

  if (data.length === 0) {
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
      <RecipeAttentionList entries={data} />
    </div>
  );
}
