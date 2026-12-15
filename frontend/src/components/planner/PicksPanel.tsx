import { Button } from "@rudehn/ui";
import { useCallback, useId, useMemo, useState, type DragEvent, type Ref } from "react";

import {
  api,
  imageUrl,
  type PlanPick,
  type PlannedMeal,
  type RecipeSummary,
  type SuggestionNote,
} from "../../api";
import { toISODate } from "../../dates";
import {
  EMPTY_SEARCH,
  isEmpty,
  toFilters,
  type Search,
} from "../../recipeSearch";
import { useAction } from "../../useAction";
import { useAppliedSearch } from "../../useAppliedSearch";
import { useLoad } from "../../useLoad";
import { RecipeSearchBox } from "../RecipeSearchBox";
import { costLabel, isFloor, money, type Costed } from "./plan";
import { placedDays, startDrag, type Placing } from "./placing";

/**
 * How many results the panel lists under its search. A column 240px wide is
 * not where to browse; a search that needs more than this needs another word.
 */
const RESULTS = 8;

/** A recipe's photo at row size, or the plate that stands in for one. */
function Thumb({ recipe }: { recipe: RecipeSummary }) {
  const url = imageUrl(recipe.image_filename);
  // Not a drag of its own: the row it is in is what is dragged.
  if (url)
    return <img className="pick-thumb" src={url} alt="" draggable={false} />;
  return (
    <span className="pick-thumb" aria-hidden="true">
      🍽️
    </span>
  );
}

/**
 * What a row's button shows: the recipe's photo and title, and the days it is
 * planned on. One element filling the whole button, since Firefox starts no
 * drag of the row from a press on the button's own box, only from something
 * inside it.
 */
function PickFace({
  recipe,
  days = [],
  note,
}: {
  recipe: RecipeSummary;
  days?: string[];
  /** Why a suggestion is in the week, and what it costs. */
  note?: SuggestionNote;
}) {
  return (
    <span className="pick-face">
      <Thumb recipe={recipe} />
      <span className="pick-text">
        <span className="pick-title">{recipe.title}</span>
        {days.length > 0 && (
          <span className="pick-days">{days.join(", ")}</span>
        )}
        {note && (note.cost !== null || note.reasons.length > 0) && (
          <span className="pick-why">
            {note.cost !== null && (
              <SuggestionCost
                cost={{
                  total: note.cost,
                  priced: note.priced,
                  total_lines: note.total_lines,
                }}
              />
            )}
            {note.reasons.map((r) => (
              <span key={r.text}>{r.text}</span>
            ))}
          </span>
        )}
      </span>
    </span>
  );
}

/**
 * A suggestion's estimated cost, marked "+" when only some of its ingredients
 * are priced, as the planner marks its costs; the words are in the title.
 */
function SuggestionCost({ cost }: { cost: Costed }) {
  return (
    <span className="pick-cost" title={costLabel(cost)}>
      est. {money(cost.total)}
      {isFloor(cost) && "+"}
    </span>
  );
}

/** What the suggest button says, or nothing for a week already over. */
function suggestLabel(
  offered: boolean,
  openNights: number,
  hasSuggestions: boolean,
) {
  if (!offered) return null;
  if (openNights === 0) return "Every night has a dinner";
  return hasSuggestions ? "Suggest a different week" : "Suggest dinners";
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
 */
export function PicksPanel({
  week,
  meals,
  placing,
  onPlacing,
  onDrag,
  searchRef,
}: {
  /** The Monday (ISO) of the week being viewed. */
  week: string;
  /** That week's meals, for which picks are on the plan already and on which days. */
  meals: PlannedMeal[];
  placing: Placing | null;
  onPlacing: (placing: Placing | null) => void;
  /**
   * Starts dragging a recipe onto the plan, or ends the drag with null. Left
   * out where nothing is dragged (a phone's sheet, over the plan it would be
   * dropped on), and the rows are then only pressed.
   */
  onDrag?: (placing: Placing | null) => void;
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
        isEmpty(applied)
          ? null
          : api.listRecipes({ ...toFilters(applied), per_page: RESULTS }),
      [applied],
    ),
  );

  const {
    data: loadedPicks,
    setData: setPicks,
    error: picksError,
    reload: reloadPicks,
  } = useLoad(useCallback(() => api.listPicks(week), [week]));
  // The last week's picks stay loaded while the next week's are asked for,
  // and they are not this week's to show.
  const picks = useMemo(
    () => loadedPicks?.filter((p) => p.week_start === week) ?? [],
    [loadedPicks, week],
  );
  // A suggestion is still offered with +: adding it makes it the owner's.
  const picked = new Set(
    picks.filter((p) => !p.suggested).map((p) => p.recipe.id),
  );

  // Asked again whenever the week's meals or picks change: placing a dinner
  // closes a night, and the reasons read the week as it now stands.
  const weekShape = meals
    .map((m) => `${m.key}:${m.meal}:${m.recipe.id}`)
    .join(",");
  const pickShape = picks.map((p) => `${p.id}:${p.suggested}`).join(",");
  const { data: suggestions } = useLoad(
    useCallback(
      () => api.weekSuggestions(week, toISODate(new Date())),
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the shapes stand for meals and picks
      [week, weekShape, pickShape],
    ),
  );
  const [suggesting, setSuggesting] = useState(false);
  // The open nights the last suggestion was asked to fill, to say so when the
  // box had too few dinners for them. Only after a suggestion, never on load.
  // Kept with the week's shape it was asked for in, so placing a dinner or
  // turning to another week retires it.
  const [shortOf, setShortOf] = useState<{
    shape: string;
    nights: number;
  } | null>(null);
  const openSuggestions = picks.filter(
    (p) => p.suggested && placedDays(p.recipe.id, meals).length === 0,
  ).length;
  const short =
    shortOf !== null &&
    shortOf.shape === `${week}|${weekShape}` &&
    openSuggestions < shortOf.nights;
  const label =
    suggestions &&
    suggestLabel(
      suggestions.offered,
      suggestions.open_nights,
      picks.some(
        (p) => p.suggested && placedDays(p.recipe.id, meals).length === 0,
      ),
    );

  const action = useAction();
  const headingId = useId();

  const choosing = (r: RecipeSummary) =>
    placing?.kind === "recipe" && placing.recipe.id === r.id;
  const press = (r: RecipeSummary) =>
    onPlacing(choosing(r) ? null : { kind: "recipe", recipe: r });
  // A row is dragged whole, from its picture, title or button alike.
  const dragRow = (r: RecipeSummary) =>
    onDrag && {
      draggable: true,
      onDragStart: (event: DragEvent) =>
        startDrag(event, { kind: "recipe", recipe: r }, onDrag),
    };

  async function add(recipeId: number) {
    let saved: PlanPick | undefined;
    const ok = await action.run(async () => {
      saved = await api.addPick(week, recipeId);
    });
    if (!ok || !saved) return;
    const pick = saved;
    if (loadedPicks === null) reloadPicks();
    // Picking a recipe twice answers the pick it already has, which is now
    // the owner's if it was a suggestion.
    else
      setPicks((prev) =>
        prev && prev.some((p) => p.id === pick.id)
          ? prev.map((p) => (p.id === pick.id ? pick : p))
          : prev && [...prev, pick],
      );
  }

  async function suggest() {
    setSuggesting(true);
    let weekPicks: PlanPick[] | undefined;
    await action.run(async () => {
      weekPicks = await api.suggestDinners(week, toISODate(new Date()));
    });
    setSuggesting(false);
    if (weekPicks) {
      setPicks(weekPicks);
      setShortOf(
        suggestions
          ? { shape: `${week}|${weekShape}`, nights: suggestions.open_nights }
          : null,
      );
    }
  }

  function turnDown(pick: PlanPick) {
    setShortOf(null);
    const before = loadedPicks;
    setPicks((prev) => prev && prev.filter((p) => p.id !== pick.id));
    void action.run(
      async () =>
        setPicks(await api.turnDownPick(pick.id, toISODate(new Date()))),
      () => setPicks(before),
    );
  }

  function remove(pick: PlanPick) {
    const before = loadedPicks;
    setPicks((prev) => prev && prev.filter((p) => p.id !== pick.id));
    void action.run(
      () => api.removePick(pick.id),
      () => setPicks(before),
    );
  }

  return (
    <aside className="picks-panel" aria-label="Picks">
      <RecipeSearchBox
        search={search}
        onChange={setSearch}
        draft={draft}
        onDraft={setDraft}
        // A recipe named in the suggestions is one being chosen for the week.
        onChooseRecipe={add}
        inputRef={searchRef}
        quietFocus={searchRef !== undefined}
        placeholder="Search recipes…"
      />

      {action.error && (
        <p className="picks-error" role="alert">
          {action.error}
        </p>
      )}

      {!isEmpty(applied) && found && (
        <>
          <ul className="pick-list" aria-label="Search results">
            {found.items.map((r) => (
              <li key={r.id} className="pick-row" {...dragRow(r)}>
                <button
                  type="button"
                  className="pick-choose"
                  aria-pressed={choosing(r)}
                  onClick={() => press(r)}
                >
                  <PickFace recipe={r} />
                </button>
                {picked.has(r.id) ? (
                  <span
                    className="pick-mark"
                    role="img"
                    aria-label="In this week's picks"
                    title="In this week's picks"
                  >
                    ✓
                  </span>
                ) : (
                  <button
                    type="button"
                    className="pick-act"
                    aria-label={`Add ${r.title} to picks`}
                    onClick={() => add(r.id)}
                  >
                    +
                  </button>
                )}
              </li>
            ))}
          </ul>
          {found.items.length === 0 && (
            <p className="picks-note">No recipes found.</p>
          )}
        </>
      )}
      {!isEmpty(applied) && searchError && (
        <p className="picks-note">
          Could not search your recipes. {searchError}
        </p>
      )}

      <h2 className="picks-heading" id={headingId}>
        This week's picks
      </h2>
      {label && (
        <Button
          size="sm"
          variant="outline"
          className="picks-suggest"
          disabled={suggesting || suggestions?.open_nights === 0}
          onClick={suggest}
        >
          {suggesting ? "Suggesting…" : label}
        </Button>
      )}
      {/* Always there, so a pick added to an empty week lands in the list a
          reader already found rather than one that appears around it. */}
      <ul className="pick-list" aria-labelledby={headingId}>
        {picks.map((p) => {
          const days = placedDays(p.recipe.id, meals);
          return (
            <li
              key={p.id}
              className={`pick-row${days.length > 0 ? " placed" : ""}`}
              {...dragRow(p.recipe)}
            >
              <button
                type="button"
                className="pick-choose"
                aria-pressed={choosing(p.recipe)}
                onClick={() => press(p.recipe)}
              >
                <PickFace
                  recipe={p.recipe}
                  days={days}
                  // Once placed, the choice is made: the plan shows its cost.
                  note={
                    p.suggested && days.length === 0
                      ? suggestions?.notes[p.id]
                      : undefined
                  }
                />
              </button>
              <button
                type="button"
                className="pick-act"
                aria-label={
                  p.suggested && days.length === 0
                    ? `Not this week: ${p.recipe.title}`
                    : `Remove ${p.recipe.title} from picks`
                }
                title={
                  p.suggested && days.length === 0 ? "Not this week" : undefined
                }
                onClick={() => (p.suggested ? turnDown(p) : remove(p))}
              >
                ✕
              </button>
            </li>
          );
        })}
      </ul>
      {short && (
        <p className="picks-note">
          Only {openSuggestions} {openSuggestions === 1 ? "dinner" : "dinners"}{" "}
          to suggest. Mark more recipes for Dinner to fill the rest.
        </p>
      )}
      {loadedPicks !== null && picks.length === 0 && (
        <p className="picks-note">
          Search for a recipe and press + to pick it for this week, then press
          it to place it.
        </p>
      )}
      {picksError && (
        <p className="picks-note">
          Could not load this week's picks. {picksError}
        </p>
      )}
    </aside>
  );
}
