import { Alert, Button, EmptyState, Input, PageHeader, Switch, ToggleGroup } from "@rudehn/ui";
import { CircleCheck, Package } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { api, type IngredientSummary, type MergeSuggestion, type RecipeAttention } from "../api";
import { LoadFailure } from "../components/LoadError";
import { NoteBadge } from "../components/NoteMark";
import { RecipeAttentionList } from "../components/RecipeAttentionList";
import { SuggestionRow } from "../components/SuggestionRow";
import { PROBLEM_GROUPS, PROBLEM_LABELS, matchesSearch, summaryLine } from "../ingredients";
import { useAction } from "../useAction";
import { useLoad } from "../useLoad";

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
  const action = useAction();
  const [params] = useSearchParams();
  // A link may ask for a view ("Needs a look" from the recipe box); otherwise
  // the page opens where this device left it.
  const [view, setView] = useState<View>(() => {
    const asked = params.get("view");
    return isView(asked) ? asked : storedView();
  });
  const [lookBy, setLookBy] = useState<LookBy>(storedLookBy);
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

  const staples = (data?.ingredients ?? []).filter((i) => i.staple !== null);
  const toRestock = staples.filter((i) => !i.staple!.in_stock).length;

  const all = data?.ingredients ?? [];
  const look = all.filter(needsLook);
  const lookCount = look.length + (data?.suggestions.length ?? 0);
  const shown = (view === "staples" ? staples : view === "all" ? all : look).filter((i) =>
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
    showStock(item.key, in_stock);
    if (
      await action.run(
        () => api.updatePantryItem(kept.id, { in_stock }),
        () => showStock(item.key, kept.in_stock),
      )
    ) {
      reload();
    }
  }

  async function addStaple(name: string): Promise<boolean> {
    const added = await action.run(() => api.addPantryItem(name, true));
    if (added) reload();
    return added;
  }

  async function dismiss(from: string, to: string) {
    if (await action.run(() => api.dismissSuggestion(from, to))) reload();
  }

  return (
    <div className="ingredients-layout">
      <PageHeader
        className="page-header"
        title="Ingredients"
        description={
          staples.length === 0 ? undefined : toRestock > 0 ? `${toRestock} to restock` : "Fully stocked"
        }
      />

      {action.error && (
        <Alert variant="destructive" className="mb-4 max-w-none">
          {action.error}
        </Alert>
      )}

      {error && (
        <LoadFailure what="your ingredients" message={error} onRetry={reload} showing={data !== null} />
      )}

      {data && (
        <>
          <div className="ingredients-controls">
            <ToggleGroup
              className="ingredients-switcher"
              label="Show"
              value={view}
              onValueChange={setView}
              options={[
                { value: "staples", label: `Staples ${staples.length}` },
                { value: "all", label: `All ${all.length}` },
                { value: "look", label: `Needs a look ${lookCount}` },
              ]}
            />
            <Input
              className="searchbar"
              type="search"
              aria-label="Search ingredients"
              placeholder="Search ingredients…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {view === "look" && (
            <div className="ingredients-controls">
              <ToggleGroup
                className="ingredients-switcher"
                label="Group"
                value={lookBy}
                onValueChange={setLookBy}
                options={[
                  { value: "ingredient", label: "By ingredient" },
                  { value: "recipe", label: "By recipe" },
                ]}
              />
            </div>
          )}

          {query.trim() && shown.length === 0 && !(view === "look" && lookBy === "recipe") && (
            <p className="list-status">No ingredients match “{query.trim()}”.</p>
          )}

          {view === "staples" && (
            <StaplesView staples={shown} query={query} onToggle={setStock} onAdd={addStaple} />
          )}
          {view === "all" && shown.map((item) => <IngredientRow key={item.key} item={item} />)}
          {view === "look" && lookBy === "recipe" && <LookByRecipe query={query} />}
          {view === "look" && lookBy === "ingredient" && (
            <LookView
              items={shown}
              suggestions={query.trim() ? [] : data.suggestions}
              query={query}
              onDismiss={dismiss}
            />
          )}
        </>
      )}
    </div>
  );
}

function StaplesView({
  staples,
  query,
  onToggle,
  onAdd,
}: {
  staples: IngredientSummary[];
  query: string;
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
      <p className="page-note">
        Staples you always keep on hand. One that runs out goes on the grocery list by itself, and
        one in stock is set aside when a recipe calls for it - with the amount, so you can still
        buy more.
      </p>

      <form className="pantry-add" onSubmit={submit}>
        <Input
          aria-label="Add a staple"
          placeholder="Add a staple, e.g. olive oil"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Button type="submit" variant="primary">
          Add
        </Button>
      </form>

      {staples.length === 0 && !query && (
        <EmptyState
          icon={<Package aria-hidden="true" />}
          title="No staples yet"
          description="Add the basics you always keep around, like salt, rice, or coffee."
        />
      )}

      <StapleGroup
        title="To restock"
        items={staples.filter((i) => !i.staple!.in_stock)}
        onToggle={onToggle}
      />
      <StapleGroup
        title="In stock"
        items={staples.filter((i) => i.staple!.in_stock)}
        onToggle={onToggle}
      />
    </>
  );
}

function StapleGroup({
  title,
  items,
  onToggle,
}: {
  title: string;
  items: IngredientSummary[];
  onToggle: (item: IngredientSummary, inStock: boolean) => void;
}) {
  if (items.length === 0) return null;
  return (
    <section className="ingredient-group" aria-label={title}>
      <h2>{title}</h2>
      {items.map((item) => {
        const kept = item.staple!;
        return (
          <div key={item.key} className={`pantry-item${kept.in_stock ? "" : " out"}`}>
            <Link className="name" to={`/ingredients/${item.key}`}>
              {kept.name}
            </Link>
            <Switch
              label="In stock"
              aria-label={`${kept.name} in stock`}
              checked={kept.in_stock}
              onCheckedChange={(checked) => onToggle(item, checked)}
            />
          </div>
        );
      })}
    </section>
  );
}

function IngredientRow({ item }: { item: IngredientSummary }) {
  return (
    <Link to={`/ingredients/${item.key}`} className="ingredient-entry">
      <span className="name">
        {item.name}
        {item.note && <NoteBadge />}
      </span>
      <span className="meta">{summaryLine(item)}</span>
      {item.problems.length > 0 && (
        <span className="tags">
          {item.problems.map((problem) => (
            <span key={problem} className="issue-tag">
              {PROBLEM_LABELS[problem]}
            </span>
          ))}
        </span>
      )}
    </Link>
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
  onDismiss,
}: {
  items: IngredientSummary[];
  suggestions: MergeSuggestion[];
  query: string;
  onDismiss: (from: string, to: string) => void;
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
        <section className="ingredient-group" aria-label="Might be the same">
          <h2>Might be the same</h2>
          {suggestions.map((s) => (
            <SuggestionRow
              key={`${s.from_key}|${s.to_key}`}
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
              onDismiss={() => onDismiss(s.from_key, s.to_key)}
            />
          ))}
        </section>
      )}
      {groups.map(([heading, found]) => (
        <section key={heading} className="ingredient-group" aria-label={heading}>
          <h2>{heading}</h2>
          {found.map((item) => (
            <IngredientRow key={item.key} item={item} />
          ))}
        </section>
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
    return <LoadFailure what="what needs a look" message={error} onRetry={reload} showing={data !== null} />;
  }
  if (!data) return null;

  const shown = query.trim() ? data.filter((entry) => entryMatches(entry, query)) : data;
  if (shown.length === 0) {
    if (query.trim()) return <p className="list-status">No recipes match “{query.trim()}”.</p>;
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
