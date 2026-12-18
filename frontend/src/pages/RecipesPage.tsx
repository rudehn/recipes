import { Button, EmptyState, Select, cn } from "@rudehn/ui";
import { CookingPot } from "lucide-react";
import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import {
  api,
  type IngredientName,
  type Page,
  type PlanPick,
  type RecipeSort,
  type RecipeSummary,
} from "../api";
import { AddToWeekButton } from "../components/AddToWeekButton";
import { AddRecipeLinks, AddRecipeMenu } from "../components/AddRecipeMenu";
import { LoadFailure } from "../components/LoadError";
import { NoMatches } from "../components/NoMatches";
import { RecipeCard } from "../components/RecipeCard";
import { RecipeFilters } from "../components/RecipeFilters";
import { RecipeSearchBox } from "../components/RecipeSearchBox";
import { below, PHONE } from "../layout";
import { thisWeek, toISODate } from "../dates";
import { resultCount, weekMarks } from "../recipeCards";
import {
  isEmpty,
  searchFromParams,
  sortFromParams,
  toFilters,
  toInput,
  writeParams,
  type Search,
} from "../recipeSearch";
import { useAppliedSearch } from "../useAppliedSearch";
import { useLoad } from "../useLoad";
import { useMediaQuery } from "../useMediaQuery";

const PER_PAGE = 24;

/** The sorts, in the menu's order. Biggest sale is offered only while sales are known. */
const SORTS: { value: RecipeSort; label: string }[] = [
  { value: "newest", label: "Recently added" },
  { value: "title", label: "A to Z" },
  { value: "cooked", label: "Recently cooked" },
  { value: "sale", label: "Biggest sale" },
];

/** A line of the page in muted 14px: the box's count, the results', Showing N of M. */
const MUTED = "m-0 text-sm text-muted-foreground";

/** The order, with its visible label beside it. */
function SortControl({
  sort,
  sorts,
  onChange,
}: {
  sort: RecipeSort;
  sorts: typeof SORTS;
  onChange: (sort: RecipeSort) => void;
}) {
  const id = useId();
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span id={id} className="text-sm text-muted-foreground">
        Sort
      </span>
      <Select
        aria-labelledby={id}
        // Wide enough for "Recently cooked", in the phone's larger type too.
        className="w-44 phone:w-48"
        options={sorts}
        value={sort}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
      />
    </div>
  );
}

interface Listing extends Page<RecipeSummary> {
  /**
   * The search and order these results answer.
   *
   * While a search is in flight the box has moved on but the results have
   * not, and pairing the new search with the old total makes the page state
   * things that were never true ("31 recipes · zuppa" for a query nothing has
   * counted yet). Carrying the search with the results keeps every number and
   * every message describing the same request.
   */
  search: Search;
  sort: RecipeSort;
}

/**
 * A request's identity, for telling whether a page fetched for one search
 * still belongs to the search on screen.
 */
function requestKey(search: Search, sort: RecipeSort): string {
  return JSON.stringify([toFilters(search), sort]);
}

/**
 * `search` with its ingredients named the way the facets name them. The URL
 * carries only an ingredient's key; until the facets answer, the token is
 * the key spelled with spaces.
 */
function named(search: Search, names: IngredientName[] | undefined): Search {
  if (!names || search.ingredients.length === 0) return search;
  return {
    ...search,
    ingredients: search.ingredients.map(
      (ingredient) => names.find((n) => n.key === ingredient.key) ?? ingredient,
    ),
  };
}

/**
 * Remembers a search a recipe was opened from, for the box's recent searches
 * and the Tags list's most-searched order. Never waited on and never reported:
 * history is a convenience, and opening the recipe is what was asked for.
 */
function remember(search: Search) {
  if (isEmpty(search)) return;
  api.recordSearch(toInput(search)).catch(() => {});
}

/**
 * How many recipes are in the box, for the header. An unfiltered listing is
 * the whole box, so its total is the count; a page opened already filtered
 * asks once.
 */
function useSavedCount(listing: Listing | null): number | null {
  const [saved, setSaved] = useState<number | null>(null);
  const whole = listing && isEmpty(listing.search) ? listing.total : null;
  // Kept for when the page goes on to filter, so the header holds still.
  if (whole !== null && whole !== saved) setSaved(whole);
  const missing = saved === null && whole === null && listing !== null;
  useEffect(() => {
    if (!missing) return;
    let current = true;
    api.listRecipes({ per_page: 1 }).then(
      (found) => current && setSaved(found.total),
      // The header goes without a count rather than the page failing for it.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [missing]);
  return whole ?? saved;
}

export default function RecipesPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  // On a phone the box takes the whole width, and the sort moves down beside
  // the count, where it is in reach with nothing picked.
  const phone = useMediaQuery(below(PHONE));

  // The URL seeds the search and then mirrors it, so a search is shareable
  // and is still there after opening a recipe and coming back. An old link's
  // `q` and `tag` arrive as a text token and tags.
  const [search, setSearch] = useState(() => searchFromParams(searchParams));
  const [sort, setSort] = useState(() => sortFromParams(searchParams));
  // What is typed and not yet a token. The grid follows it once it settles.
  const [draft, setDraft] = useState("");
  // The search the page asks for: the tokens, with the typing standing in as
  // the text until there is a text token.
  const applied = useAppliedSearch(search, draft);

  // Asked with the list's own search, so each count is what picking that
  // tag would leave.
  const { data: facets, error: facetsError } = useLoad(
    useCallback(() => api.recipeFacets(toFilters(applied)), [applied]),
  );

  const {
    data: listing,
    setData: setListing,
    error,
    loading,
    reload,
  } = useLoad<Listing>(
    useCallback(async () => {
      const first = await api.listRecipes({
        ...toFilters(applied),
        sort,
        page: 1,
        per_page: PER_PAGE,
      });
      return { ...first, search: applied, sort };
    }, [applied, sort]),
  );
  const saved = useSavedCount(listing);

  // This week's planned meals and picks, for the cards' marks and buttons.
  // Asked once beside the list, and never failing it: without them the cards
  // simply go without marks.
  const [today] = useState(() => new Date());
  const week = useMemo(() => thisWeek(today), [today]);
  const { data: meals } = useLoad(useCallback(() => api.listMealPlan(week.start, week.end), [week]));
  const { data: loadedPicks } = useLoad(useCallback(() => api.listPicks(week.start), [week]));
  // The picks as the page has changed them since they loaded.
  const [changed, setChanged] = useState<Map<number, PlanPick | null>>(new Map());
  // The last Add to this week's outcome in words, and the recipe whose press
  // failed, if it did.
  const [weekStatus, setWeekStatus] = useState<{ message: string; failedId: number | null }>({
    message: "",
    failedId: null,
  });
  // A failure is about the list it was pressed in. A new search or sort is
  // another list, where the line would sit on a card that may not even be the
  // one pressed in the reader's mind, so it goes. Keyed on what is asked for,
  // not the search object, which changes when an ingredient's name arrives.
  const listKey = JSON.stringify([toFilters(applied), sort]);
  const [statusKey, setStatusKey] = useState(listKey);
  if (statusKey !== listKey) {
    setStatusKey(listKey);
    setWeekStatus({ message: "", failedId: null });
  }
  const picks = useMemo(() => {
    const byRecipe = new Map((loadedPicks ?? []).map((p) => [p.recipe.id, p]));
    for (const [id, pick] of changed) {
      if (pick) byRecipe.set(id, pick);
      else byRecipe.delete(id);
    }
    return byRecipe;
  }, [loadedPicks, changed]);
  const marks = useMemo(
    () => weekMarks(meals ?? [], [...picks.values()], toISODate(today)),
    [meals, picks, today],
  );
  const [loadingMore, setLoadingMore] = useState(false);

  // Sales are unknown with pricing off or no store, and there is nothing then
  // to sort by. A bookmark asking for it is put back to A-Z once the facets
  // say so, so the menu, the URL and the request agree.
  if (facets && facets.on_sale === null && sort === "sale") setSort("title");
  const saleSortable = facets ? facets.on_sale !== null : sort === "sale";

  useEffect(() => {
    const next = writeParams(applied, sort, new URLSearchParams(searchParams));
    // Navigating only on a real change matters: setSearchParams is a new
    // function after each navigation, so an unconditional call here would
    // re-trigger this effect forever.
    if (next.toString() === searchParams.toString()) return;
    // Replaced rather than pushed, so Back leaves the page instead of
    // stepping back through every token and letter.
    setSearchParams(next, { replace: true });
  }, [applied, sort, searchParams, setSearchParams]);

  /** A search set from outside the box: what was typed is part of it now. */
  function replaceSearch(next: Search) {
    setSearch(next);
    setDraft("");
  }

  function openRecipe(id: number) {
    // The box's tokens are the search; the typing was finding this recipe.
    remember(search);
    navigate(`/recipes/${id}`);
  }

  async function loadMore() {
    if (!listing) return;
    // The next page of what is on screen, which is not always what is being
    // asked for: a new search may be in flight. useLoad guards its own
    // requests, but "load more" is ours to keep straight, so the page lands
    // only on the results it continues.
    const wanted = requestKey(listing.search, listing.sort);
    const after = listing.page;
    setLoadingMore(true);
    try {
      const more = await api.listRecipes({
        ...toFilters(listing.search),
        sort: listing.sort,
        page: after + 1,
        per_page: PER_PAGE,
      });
      // `more` carries the newer total too: the collection may have changed
      // since the first page was fetched.
      setListing((loaded) =>
        loaded && loaded.page === after && requestKey(loaded.search, loaded.sort) === wanted
          ? { ...more, search: loaded.search, sort: loaded.sort, items: [...loaded.items, ...more.items] }
          : loaded,
      );
    } catch {
      // What is on screen stays; the button is still there for another try.
    } finally {
      setLoadingMore(false);
    }
  }

  // Made once per change rather than per render: the box asks again when its
  // search does.
  const boxSearch = useMemo(() => named(search, facets?.ingredients), [search, facets]);
  // Everything below describes the results on screen, so it reads the search
  // they answer rather than the one the user is part-way through building.
  const answered = useMemo(
    () => listing && named(listing.search, facets?.ingredients),
    [listing, facets],
  );
  const shown = listing?.items.length ?? 0;
  const total = listing?.total ?? 0;
  const emptyBox = listing !== null && total === 0 && isEmpty(listing.search);
  // A failed refresh leaves results worth keeping, so the page empties itself
  // only when the failure left it with nothing at all.
  const blank = error !== null && listing === null;
  const sorts = SORTS.filter(({ value }) => value !== "sale" || saleSortable);

  const sortControl = <SortControl sort={sort} sorts={sorts} onChange={setSort} />;
  // At the row's end beside the filters; on a phone it leads the line the sort ends.
  const count = answered && (
    <p className={cn(MUTED, !phone && "ml-auto")}>{resultCount(total, answered.meal)}</p>
  );

  return (
    <>
      {/* The board draws the box, the sort and Add recipe a full 44px, as
          tall as the filter pills, on every pointer. */}
      <header className="mb-5 flex [--control-height:var(--control-height-comfortable)] flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-baseline gap-4">
          <h1 className="m-0 font-sans text-3xl font-semibold tracking-tight text-foreground">Recipes</h1>
          {saved !== null && <p className={MUTED}>{resultCount(saved, null)}</p>}
        </div>
        <AddRecipeMenu />
      </header>

      {/* An empty box has nothing to search, sort or filter; its empty state
          says how to fill it. */}
      {!emptyBox && (
        <div className="mb-5 flex flex-col gap-3 [--control-height:var(--control-height-comfortable)]">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <RecipeSearchBox
                search={boxSearch}
                onChange={setSearch}
                draft={draft}
                onDraft={setDraft}
                onChooseRecipe={openRecipe}
              />
            </div>
            {!phone && sortControl}
          </div>
          {!blank && (
            // As tall as a pill while the pills wait, so their arrival moves nothing below.
            <div className="flex min-h-11 flex-wrap items-center gap-3">
              {/* The pills wait for the facets' first answer, or their failure,
                  and arrive together: On sale today, shown only with sale data,
                  would otherwise land late and push Tags along under the pointer. */}
              {(facets !== null || facetsError !== null) && (
                <RecipeFilters search={search} facets={facets} onChange={setSearch} />
              )}
              {!phone && count}
            </div>
          )}
          {!blank && phone && (
            <div className="flex items-center justify-between gap-3">
              {count}
              {sortControl}
            </div>
          )}
        </div>
      )}

      {/* Heard, not seen: the card's mark and the button's look show a
          change, and a failure is shown on the card pressed. */}
      <p role="status" className="sr-only m-0">
        {weekStatus.message}
      </p>

      {error && (
        <LoadFailure
          what="your recipes"
          message={error}
          onRetry={reload}
          showing={listing !== null}
        />
      )}

      {!blank && !listing && loading && <p className={cn(MUTED, "py-8 text-center")}>Loading recipes…</p>}

      {!blank && emptyBox && (
        <EmptyState
          icon={<CookingPot aria-hidden="true" />}
          title="Your recipe box is empty"
          description="Paste a link to a recipe you like, find one on the web, or write your own."
          actions={<AddRecipeLinks />}
        />
      )}

      {!blank && listing && answered && shown > 0 && (
        // Results are dimmed rather than cleared while the next search loads,
        // so the page does not flash empty on every keystroke.
        <ul
          aria-label="Recipes"
          className={cn(
            "m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(--spacing(60),1fr))] gap-5 p-0",
            "transition-opacity duration-(--duration-base) phone:grid-cols-1 phone:gap-2.5",
            loading && "opacity-55",
          )}
        >
          {listing.items.map((r) => (
            <li key={r.id} className="grid">
              <RecipeCard
                recipe={r}
                mark={marks.get(r.id)}
                problem={weekStatus.failedId === r.id ? "Couldn't change this week. Try again." : undefined}
                onOpen={() => remember(answered)}
                action={
                  <AddToWeekButton
                    recipe={r}
                    weekStart={week.start}
                    pick={picks.get(r.id)}
                    onChange={(pick) => setChanged((c) => new Map(c).set(r.id, pick))}
                    onStatus={(message, failed) => setWeekStatus({ message, failedId: failed ? r.id : null })}
                  />
                }
              />
            </li>
          ))}
        </ul>
      )}

      {!blank && shown > 0 && shown < total && (
        <div className="mt-8 flex items-center justify-center gap-4">
          {/* Not while the next search loads: the page it would add belongs
              to the results about to be replaced. */}
          <Button variant="outline" onClick={loadMore} disabled={loadingMore || loading}>
            {loadingMore ? "Loading…" : "Load more"}
          </Button>
          <p className={MUTED}>
            Showing {shown} of {total}
          </p>
        </div>
      )}

      {!blank && answered && total === 0 && !isEmpty(answered) && (
        <NoMatches search={answered} onChange={replaceSearch} />
      )}
    </>
  );
}
