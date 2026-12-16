import { Badge, Button, Dialog, Input } from "@rudehn/ui";
import { useCallback, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Link } from "react-router-dom";

import {
  api,
  type FoodChoice,
  type NutritionIssue,
  type NutritionLine,
  type RecipeNutrition,
} from "../api";
import { CARD_LIST } from "../cardList";
import { ISSUE_LABELS } from "../issues";
import { useDebounced } from "../useDebounced";
import { dialogPresence, type DialogPresence } from "../useDialogData";
import { useLoad } from "../useLoad";

/** The reasons whose fix is editing the recipe line rather than choosing a food. */
const RECIPE_SIDE: ReadonlySet<NutritionIssue> = new Set<NutritionIssue>([
  "amount_in_name",
  "no_amount",
  "check_line",
]);

/** How many other recipes are named before the rest are counted instead. */
const NAMED_RECIPES = 3;

/** Whole numbers: a tenth of a gram of fat is precision the data does not have. */
const whole = (n: number) => Math.round(n).toLocaleString("en-US");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function unmeasured(nutrition: RecipeNutrition): NutritionLine[] {
  return nutrition.lines.filter((line) => !line.measured);
}

/**
 * Nutrition per serving, under the cost in the recipe's header.
 *
 * Either the whole figure or none of it. A recipe with one ingredient that
 * cannot be counted does not show a smaller number with a footnote: calories
 * short by the butter are not roughly right, they are wrong in the way that
 * looks right. So the line says it is unavailable and how much is in the way,
 * and "See why" opens the breakdown where each reason is.
 */
export function NutritionStatus({
  nutrition,
  onExplain,
}: {
  nutrition: RecipeNutrition;
  onExplain: () => void;
}) {
  // Nothing measured at all - an empty recipe, or one made only of things to
  // taste - has nothing to say, rather than a figure of zero.
  if (nutrition.total_lines === 0) return null;

  const figure = nutrition.per_serving;
  // Left to taste, or left out by a person: either way not in the figure.
  const notCounted = nutrition.lines.filter((line) => !line.measured || line.skipped).length;
  if (figure) {
    return (
      <p className="recipe-nutrition">
        <span className="kcal">{whole(figure.kcal)} kcal a serving</span>
        <span className="macros">
          {whole(figure.protein_g)} g protein · {whole(figure.fat_g)} g fat ·{" "}
          {whole(figure.carbs_g)} g carbs · {whole(figure.sodium_mg)} mg sodium
        </span>
        {notCounted > 0 && (
          <span className="coverage">not counting {plural(notCounted, "ingredient")}</span>
        )}
        <button type="button" className="explain" onClick={onExplain}>
          How it&rsquo;s counted
        </button>
      </p>
    );
  }

  const blocked = nutrition.total_lines - nutrition.counted;
  return (
    <p className="recipe-nutrition doubtful">
      <span className="kcal">Nutrition unavailable</span>
      <span className="coverage">
        {blocked > 0
          ? `${blocked} of ${plural(nutrition.total_lines, "ingredient")} can't be counted`
          : "the recipe doesn't say how many it serves"}
      </span>
      <button type="button" className="explain" onClick={onExplain}>
        See why
      </button>
    </p>
  );
}

/**
 * Every ingredient's part in the nutrition, and the way to fix each one.
 *
 * Shown even when the figure is complete, because a complete figure can
 * still be wrong: an ingredient counted as the wrong food is only visible by
 * reading which food it was counted as. Folded unless there is something to
 * fix or someone asked.
 */
export function NutritionBreakdown({
  nutrition,
  recipeId,
  open,
  onToggle,
  onChoose,
  onForget,
  sectionRef,
  marked = null,
  markedRef,
}: {
  nutrition: RecipeNutrition;
  recipeId: number;
  open: boolean;
  onToggle: (open: boolean) => void;
  onChoose: (line: NutritionLine) => void;
  onForget: (line: NutritionLine) => void;
  sectionRef: Ref<HTMLDetailsElement>;
  /** The ingredient id, from the URL, whose line the reader was sent to. */
  marked?: string | null;
  markedRef?: Ref<HTMLLIElement>;
}) {
  if (nutrition.total_lines === 0) return null;

  const blocked = nutrition.total_lines - nutrition.counted;
  const measured = nutrition.lines.filter((line) => line.measured);
  const toTaste = unmeasured(nutrition);

  return (
    <details
      className="fold-section nutrition-section"
      id="nutrition"
      ref={sectionRef}
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
    >
      <summary>
        Nutrition breakdown
        <span className="count">
          {blocked > 0 ? `${blocked} to fix` : nutrition.servings ? "all counted" : "needs servings"}
        </span>
      </summary>
      <p className="section-note">
        Each ingredient is weighed and counted as a USDA food. A food chosen here holds for every
        recipe that uses the ingredient, and one that doesn&rsquo;t matter to the figure, like a
        garnish, can be left out. An amount that can&rsquo;t be weighed - a can, a bunch - is fixed by
        editing the recipe to give a weight.
      </p>
      {!nutrition.servings && (
        <p className="section-note">
          The recipe doesn&rsquo;t say how many it serves, so there is nothing to divide by.{" "}
          <Link to={`/recipes/${recipeId}/edit`}>Add the servings</Link>.
        </p>
      )}
      <ul className="nutrition-lines">
        {measured.map((line) => {
          const recipeSide = line.issue !== null && RECIPE_SIDE.has(line.issue);
          const isMarked = String(line.ingredient_id) === marked;
          const classes = [line.issue && "doubtful", isMarked && "highlighted"].filter(Boolean);
          return (
            <li
              key={line.ingredient_id}
              className={classes.join(" ") || undefined}
              ref={isMarked ? markedRef : undefined}
              // Not in the tab order - the row is not a control. It takes
              // focus only because the app sent the reader to it.
              tabIndex={isMarked ? -1 : undefined}
              aria-current={isMarked ? "true" : undefined}
            >
              <span className="what">
                {line.ingredient_key ? (
                  <Link className="name" to={`/ingredients/${line.ingredient_key}`}>
                    {line.name}
                  </Link>
                ) : (
                  <span className="name">{line.name}</span>
                )}
                <span className="food">
                  {line.skipped ? "Not counted" : line.food ? line.food.description : "No food chosen"}
                  {line.hand_picked && <span className="chosen-by"> · your choice</span>}
                </span>
              </span>
              <span className="figures">
                {line.skipped ? null : line.nutrients && line.grams !== null ? (
                  `${whole(line.grams)} g · ${whole(line.nutrients.kcal)} kcal`
                ) : (
                  <span className="issue-tag">{ISSUE_LABELS[line.issue ?? "no_food"]}</span>
                )}
              </span>
              <span className="fix">
                {line.skipped ? (
                  <Button variant="outline" size="sm" onClick={() => onForget(line)}>
                    Count it
                  </Button>
                ) : recipeSide ? (
                  <Button
                    variant="outline"
                    size="sm"
                    render={<Link to={`/recipes/${recipeId}/edit`} />}
                  >
                    Edit line
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => onChoose(line)}>
                    {line.food ? "Change food" : "Choose food"}
                  </Button>
                )}
                {line.hand_picked && !line.skipped && (
                  <Button variant="outline" size="sm" onClick={() => onForget(line)}>
                    Use default
                  </Button>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {toTaste.length > 0 && (
        <p className="section-note">
          Not counted, since the recipe leaves them to taste:{" "}
          {toTaste.map((line) => line.name).join(", ")}.
        </p>
      )}
    </details>
  );
}

/**
 * Choose which USDA food an ingredient means.
 *
 * Starts searched for the ingredient itself, since that is nearly always the
 * right first guess and saves typing it on a phone.
 */
export function FoodPickerModal({
  line,
  recipeId,
  ingredientKey,
  onPick,
  onClose,
  open = true,
  onOpenChangeComplete,
}: DialogPresence & {
  line: Pick<NutritionLine, "key" | "name" | "food">;
  /** The recipe the picker was opened from, which is not an "other" recipe. Absent on an ingredient's own page. */
  recipeId?: number;
  /** Where the ingredient's own page is; absent where there is none, as for a pasted line. */
  ingredientKey?: string;
  /** Null: the ingredient does not count. */
  onPick: (food: FoodChoice | null) => void;
  onClose: () => void;
}) {
  // A choice holds for every recipe with this ingredient, so the picker says
  // which ones before it is made. Quiet if it cannot be asked: the choice is
  // no less valid for the list being missing.
  const { data: uses } = useLoad(
    useCallback(() => api.nutritionUses(line.key), [line.key]),
  );
  const others = (uses ?? []).filter((recipe) => recipe.id !== recipeId);
  const named = others.slice(0, NAMED_RECIPES).map((recipe) => recipe.title);
  const unnamed = others.length - named.length;

  const searchBox = useRef<HTMLInputElement>(null);

  return (
    <Dialog
      title={`Food for “${line.name}”`}
      {...dialogPresence({ open, onOpenChangeComplete })}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      initialFocus={searchBox}
    >
      {uses && (
        <p className="modal-reach">
          {others.length === 0
            ? `No ${recipeId === undefined ? "" : "other "}recipe uses “${line.name}” yet. A choice here holds for any that do later.`
            : `${recipeId === undefined ? "Changes" : "Also changes"} ${plural(
                others.length,
                recipeId === undefined ? "recipe" : "other recipe",
              )}: ${named.join(", ")}${unnamed > 0 ? ` and ${unnamed} more` : ""}.`}
        </p>
      )}
      <FoodSearch line={line} onPick={onPick} layout="dialog" inputRef={searchBox}>
        {/* For what does not matter to the figure - a garnish, a sprinkle -
            and for what no food list has, which a misspelling makes of
            anything. */}
        <button type="button" className="modal-food skip" onClick={() => onPick(null)}>
          Don&rsquo;t count this ingredient
        </button>
        {ingredientKey && (
          <Link className="modal-food skip" to={`/ingredients/${ingredientKey}`}>
            Open {line.name}&rsquo;s page
          </Link>
        )}
      </FoodSearch>
    </Dialog>
  );
}

/**
 * The search for a USDA food, without a dialog around it.
 *
 * Starts searched for the ingredient itself, since that is nearly always the
 * right first guess and saves typing it on a phone. `"dialog"` is the legacy
 * modal body; `"inline"` is for a page.
 */
export function FoodSearch({
  line,
  onPick,
  autoFocus,
  layout,
  inputRef,
  children,
}: {
  line: Pick<NutritionLine, "key" | "food">;
  onPick: (food: FoodChoice) => void;
  autoFocus?: boolean;
  layout: "dialog" | "inline";
  /** For a dialog's `initialFocus`. */
  inputRef?: Ref<HTMLInputElement>;
  /** Dialog layout only: rows that follow the foods in the same list. */
  children?: ReactNode;
}) {
  const [query, setQuery] = useState(() => line.key.split("-").join(" "));
  // Set by the inline Search button so a submit does not wait out the debounce;
  // typing again hands the search back to it.
  const [submitted, setSubmitted] = useState<string | null>(null);
  const debounced = useDebounced(query.trim());
  const search = submitted ?? debounced;
  const { data, error, loading } = useLoad(
    useCallback(() => (search ? api.searchFoods(search) : Promise.resolve([])), [search]),
  );

  // The food in force comes first, whatever the search returns: it is what
  // the reader is deciding whether to keep, and a search ranks the plainest
  // descriptions first, which can bury it several rows down.
  const found = useMemo(() => {
    const current = line.food;
    const rest = (data ?? []).filter((food) => food.fdc_id !== current?.fdc_id);
    return current ? [current, ...rest] : rest;
  }, [data, line.food]);
  const empty = error ?? (loading ? "Looking…" : search ? "No foods match that." : "Type to search.");

  if (layout === "inline") {
    return (
      <div className="flex flex-col gap-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(query.trim());
          }}
        >
          <Input
            ref={inputRef}
            autoFocus={autoFocus}
            aria-label="Search foods"
            placeholder="Search USDA foods…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSubmitted(null);
            }}
          />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        {found.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{empty}</p>
        ) : (
          <ul className={CARD_LIST}>
            {found.map((food) => (
              <li key={food.fdc_id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium text-foreground wrap-anywhere">
                    {food.description}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {whole(food.per_100g.kcal)} kcal / 100 g
                  </span>
                </span>
                {food.fdc_id === line.food?.fdc_id ? (
                  <Badge variant="success">In use</Badge>
                ) : (
                  <Button
                    variant="secondary"
                    aria-label={`Use ${food.description}`}
                    onClick={() => onPick(food)}
                  >
                    Use this
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  return (
    <>
      <div className="modal-search bg-popover">
        <Input
          ref={inputRef}
          autoFocus={autoFocus}
          aria-label="Search foods"
          placeholder="Search USDA foods…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="modal-list">
        {found.map((food) => {
          const chosen = food.fdc_id === line.food?.fdc_id;
          return (
            <button
              key={food.fdc_id}
              type="button"
              className={`modal-food${chosen ? " chosen" : ""}`}
              aria-pressed={chosen}
              onClick={() => onPick(food)}
            >
              <span className="description">{food.description}</span>
              <span className="per">{whole(food.per_100g.kcal)} kcal / 100 g</span>
            </button>
          );
        })}
        {found.length === 0 && <p className="modal-note">{empty}</p>}
        {children}
      </div>
    </>
  );
}
