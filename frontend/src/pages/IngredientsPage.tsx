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
import { CircleCheck, Package } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { api, type IngredientSummary, type MergeSuggestion, type RecipeAttention } from "../api";
import { CARD_LIST } from "../cardList";
import { LoadFailure } from "../components/LoadError";
import { NoteBadge } from "../components/NoteMark";
import { RecipeAttentionList } from "../components/RecipeAttentionList";
import { SuggestionRow } from "../components/SuggestionRow";
import { PROBLEM_GROUPS, PROBLEM_LABELS, matchesSearch, summaryLine } from "../ingredients";
import { below, PHONE } from "../layout";
import { useAction } from "../useAction";
import { useLoad } from "../useLoad";
import { useMediaQuery } from "../useMediaQuery";
import { useRefocus } from "../useRefocus";

type View = "staples" | "all" | "look";
const VIEWS: readonly View[] = ["staples", "all", "look"];
const VIEW_KEY = "ingredients-view";

const isView = (value: string | null): value is View => VIEWS.includes(value as View);

/** The view this device used last. A per-device convenience, lost harmlessly. */
function storedView(): View {
  try {
    const stored = localStorage.getItem(VIEW_KEY);
    return isView(stored) ? stored : "staples";
  } catch {
    return "staples";
  }
}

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

/** The line a search that finds nothing leaves in a view's place. */
const NO_MATCH = "m-0 py-8 text-center text-sm text-muted-foreground";

/** A suggested merge's identity, for its row's key and its "Not the same". */
const suggestionKey = (s: MergeSuggestion) => `${s.from_key}|${s.to_key}`;

/** Whether anything about an ingredient needs a look, merges aside. */
const needsLook = (item: IngredientSummary) => item.problems.some((p) => p !== "merge");

/**
 * The Ingredients tab: every ingredient seen whole, starting from the staples.
 *
 * It replaced Pantry, so its first screen is the pantry's job - restocking -
 * and stays one tap from the cupboard: staples that ran out come first, and
 * the switch is on the row. Everything else about an ingredient is on its
 * own page, which each name links to. See the spec in
 * docs/superpowers/specs/2026-10-04-ingredients-page-design.md.
 */
export default function IngredientsPage() {
  const { data, setData, error, reload } = useLoad(useCallback(() => api.listIngredients(), []));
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
  // On a phone each switcher takes the controls row to itself.
  const phone = useMediaQuery(below(PHONE));
  // A staple's switch moves to the other group's card when it flips, which
  // remounts it; focus follows it there, and back again if the server refuses.
  const switches = useRef(new Map<string, HTMLElement>());
  const refocus = useRefocus();
  const keepSwitch = useCallback((key: string, el: HTMLElement | null) => {
    if (el) switches.current.set(key, el);
    else switches.current.delete(key);
  }, []);
  // A suggestion turned down leaves the list once it reloads; focus goes to
  // a neighbour's "Not the same", or to the view switcher when none is left.
  const dismissButtons = useRef(new Map<string, HTMLElement>());
  const keepDismiss = useCallback((key: string, el: HTMLElement | null) => {
    if (el) dismissButtons.current.set(key, el);
    else dismissButtons.current.delete(key);
  }, []);
  const viewSwitcher = useRef<HTMLDivElement>(null);
  const [params] = useSearchParams();
  // A link may ask for a view ("Needs a look" from the recipe box); otherwise
  // the page opens where this device left it.
  const [view, setView] = useState<View>(() => {
    const asked = params.get("view");
    return isView(asked) ? asked : storedView();
  });
  const [lookBy, setLookBy] = useState<LookBy>(storedLookBy);
  // Sent here by an action that took away the page focus was on (a staple's
  // own page, once it is no longer kept): focus goes to the view it landed
  // in, once, then the request is dropped so a reload does not repeat it.
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if ((location.state as { focus?: string } | null)?.focus !== "view") return;
    refocus(() => viewSwitcher.current?.querySelector<HTMLElement>('[aria-pressed="true"]'));
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [location, navigate, refocus]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // A per-device convenience; nothing is lost if it cannot be kept.
    }
  }, [view]);

  useEffect(() => {
    try {
      localStorage.setItem(LOOK_BY_KEY, lookBy);
    } catch {
      // As above.
    }
  }, [lookBy]);

  const stapleItems = (data?.ingredients ?? []).filter((i) => i.staple !== null);
  const toRestock = stapleItems.filter((i) => !i.staple!.in_stock).length;

  const all = data?.ingredients ?? [];
  const look = all.filter(needsLook);
  const lookCount = look.length + (data?.suggestions.length ?? 0);
  const shown = (view === "staples" ? stapleItems : view === "all" ? all : look).filter((i) =>
    matchesSearch(i, query),
  );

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
    const offered = data?.suggestions ?? [];
    const at = offered.findIndex((s) => suggestionKey(s) === suggestionKey(suggestion));
    const after = offered[at + 1];
    const before = at > 0 ? offered[at - 1] : undefined;
    if (await runSuggestions(() => api.dismissSuggestion(suggestion.from_key, suggestion.to_key))) {
      refocus(
        () =>
          (after && dismissButtons.current.get(suggestionKey(after))) ||
          (before && dismissButtons.current.get(suggestionKey(before))) ||
          viewSwitcher.current?.querySelector<HTMLElement>('[aria-pressed="true"]'),
      );
      reload();
    }
  }

  return (
    <div className="max-w-xl">
      <PageHeader
        className="page-header"
        title="Ingredients"
        description={
          stapleItems.length === 0
            ? undefined
            : toRestock > 0
              ? `${toRestock} to restock`
              : "Fully stocked"
        }
      />

      <div className="flex flex-col gap-4">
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

        {data && (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <ToggleGroup
                ref={viewSwitcher}
                label="Show"
                fill={phone}
                value={view}
                onValueChange={setView}
                options={[
                  { value: "staples", label: `Staples ${stapleItems.length}` },
                  { value: "all", label: `All ${all.length}` },
                  { value: "look", label: `Needs a look ${lookCount}` },
                ]}
              />
              {/* Wide enough for its placeholder beside the switcher; on a
                  phone it wraps under it and takes the row. */}
              <Input
                className="min-w-70 flex-1 phone:min-w-0"
                type="search"
                aria-label="Search ingredients"
                placeholder="Search ingredients…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>

            {view === "look" && (
              <div className="flex flex-wrap items-center gap-3">
                <ToggleGroup
                  label="Group"
                  fill={phone}
                  value={lookBy}
                  onValueChange={setLookBy}
                  options={[
                    { value: "ingredient", label: "By ingredient" },
                    { value: "recipe", label: "By recipe" },
                  ]}
                />
              </div>
            )}

            {/* Staples says so in its own part, under the add form. */}
            {query.trim() &&
              shown.length === 0 &&
              view !== "staples" &&
              !(view === "look" && lookBy === "recipe") && (
                <p className={NO_MATCH}>No ingredients match “{query.trim()}”.</p>
              )}

            {view === "staples" && (
              <StaplesView
                staples={shown}
                query={query}
                error={staples.error}
                keepSwitch={keepSwitch}
                onToggle={setStock}
                onAdd={addStaple}
              />
            )}
            {view === "all" && shown.length > 0 && (
              <Card as="section" aria-label="All ingredients">
                <ul className={CARD_LIST}>
                  {shown.map((item) => (
                    <IngredientRow key={item.key} item={item} />
                  ))}
                </ul>
              </Card>
            )}
            {view === "look" && lookBy === "recipe" && <LookByRecipe query={query} />}
            {view === "look" && lookBy === "ingredient" && (
              <LookView
                items={shown}
                suggestions={query.trim() ? [] : data.suggestions}
                query={query}
                error={suggestions.error}
                keepDismiss={keepDismiss}
                onDismiss={dismiss}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function StaplesView({
  staples,
  query,
  error,
  keepSwitch,
  onToggle,
  onAdd,
}: {
  staples: IngredientSummary[];
  query: string;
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

      {/* Where the groups would be, so it does not read as the page's end. */}
      {staples.length === 0 && query.trim() && (
        <p className={NO_MATCH}>No ingredients match “{query.trim()}”.</p>
      )}

      {staples.length === 0 && !query.trim() && (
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
 * A row in All and Needs a look: the name, one muted line, then a badge for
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
 * Grouped by the job each needs, because the fixes differ: a product is
 * chosen at the store, a food from USDA's, a line is edited in its recipe.
 * An ingredient with two problems is in two groups, once for each fix.
 */
function LookView({
  items,
  suggestions,
  query,
  error,
  keepDismiss,
  onDismiss,
}: {
  items: IngredientSummary[];
  suggestions: MergeSuggestion[];
  query: string;
  /** Why the last "Not the same" did not go through. */
  error: string | null;
  /** Keeps each suggestion's "Not the same" by its key, for focus to move to a neighbour's. */
  keepDismiss: (key: string, el: HTMLElement | null) => void;
  onDismiss: (suggestion: MergeSuggestion) => void;
}) {
  const groups = PROBLEM_GROUPS.map(
    ([problem, heading]) => [heading, items.filter((i) => i.problems.includes(problem))] as const,
  ).filter(([, found]) => found.length > 0);

  if (groups.length === 0 && suggestions.length === 0) {
    // With a search on, the page already says nothing matched; this would be false.
    if (query.trim()) return null;
    return (
      <EmptyState
        icon={<CircleCheck aria-hidden="true" />}
        title="Nothing needs a look"
        description="Every ingredient has a product, a food and a recipe line that reads right."
      />
    );
  }
  return (
    <>
      {suggestions.length > 0 && (
        <Card as="section" aria-label="Might be the same">
          <CardHeader title="Might be the same" />
          <div className="flex flex-col gap-3">
            {error && (
              <Alert variant="destructive" className="max-w-none">
                {error}
              </Alert>
            )}
            <ul className={CARD_LIST}>
              {suggestions.map((s) => (
                <SuggestionRow
                  key={suggestionKey(s)}
                  suggestion={s}
                  merge={
                    <Button
                      variant="outline"
                      size="sm"
                      render={<Link to={`/ingredients/${s.from_key}?merge=${encodeURIComponent(s.to_key)}`} />}
                    >
                      Merge
                    </Button>
                  }
                  dismissRef={(el) => keepDismiss(suggestionKey(s), el)}
                  onDismiss={() => onDismiss(s)}
                />
              ))}
            </ul>
          </div>
        </Card>
      )}
      {groups.map(([heading, found]) => (
        <Card as="section" key={heading} aria-label={heading}>
          <CardHeader title={heading} />
          <ul className={CARD_LIST}>
            {found.map((item) => (
              <IngredientRow key={item.key} item={item} />
            ))}
          </ul>
        </Card>
      ))}
    </>
  );
}

/** Whether a recipe's entry has the search's words in its title or in a line's name. */
function entryMatches(entry: RecipeAttention, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return (
    entry.recipe.title.toLowerCase().includes(needle) ||
    entry.issues.some((issue) => issue.name.toLowerCase().includes(needle))
  );
}

/**
 * The same problems as the other grouping, gathered by recipe so a recipe's
 * lines can be fixed in one sitting. Loaded only when asked for, since the
 * ingredient grouping never needs it.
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
        // No mb-4: the page's column spaces the notice.
        className=""
      />
    );
  }
  if (!data) return null;

  const shown = query.trim() ? data.filter((entry) => entryMatches(entry, query)) : data;
  if (shown.length === 0) {
    if (query.trim()) return <p className={NO_MATCH}>No recipes match “{query.trim()}”.</p>;
    return (
      <EmptyState
        icon={<CircleCheck aria-hidden="true" />}
        title="Nothing needs a look"
        description="Every recipe's lines read right."
      />
    );
  }
  return <RecipeAttentionList entries={shown} />;
}
