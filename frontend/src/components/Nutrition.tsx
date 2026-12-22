import { Badge, Button, Dialog, Input, TextLink, cn } from "@rudehn/ui";
import { ChevronDown } from "lucide-react";
import { useCallback, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { Link } from "react-router-dom";

import {
  api,
  type FoodChoice,
  type NutritionIssue,
  type NutritionLine,
  type RecipeNutrition,
} from "../api";
import { ISSUE_LABELS } from "../issues";
import { useDebounced } from "../useDebounced";
import { dialogPresence, type DialogPresence } from "../useDialogData";
import { useLoad } from "../useLoad";
import { MARKED_ROW } from "./detail/styles";
import { InlineResults } from "./InlineResults";
import {
  PICKER_CHOSEN,
  PICKER_DESCRIPTION,
  PICKER_FIGURE,
  PICKER_LIST,
  PICKER_NOTE,
  PICKER_ROW,
  PICKER_SEARCH,
  PICKER_SKIP,
} from "./pickerStyles";

/** The reasons whose fix is editing the recipe line rather than choosing a food. */
const RECIPE_SIDE: ReadonlySet<NutritionIssue> = new Set<NutritionIssue>([
  "amount_in_name",
  "no_amount",
  "check_line",
]);

/** A note in the breakdown: muted, and a reading width wide. */
const NOTE = "m-0 mb-3 max-w-prose text-sm text-muted-foreground";

/** How many other recipes are named before the rest are counted instead. */
const NAMED_RECIPES = 3;

/** Whole numbers: a tenth of a gram of fat is precision the data does not have. */
const whole = (n: number) => Math.round(n).toLocaleString("en-US");

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function unmeasured(nutrition: RecipeNutrition): NutritionLine[] {
  return nutrition.lines.filter((line) => !line.measured);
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
      // Clear of the sticky header when the per-serving card scrolls to it.
      className="group mb-8 scroll-mt-(--topbar-clearance) phone:mb-6"
      id="nutrition"
      ref={sectionRef}
      open={open}
      onToggle={(e) => onToggle(e.currentTarget.open)}
    >
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center gap-2.5 text-lg font-semibold tracking-tight",
          "text-muted-foreground group-open:mb-3 group-open:text-foreground",
          "[&::-webkit-details-marker]:hidden",
        )}
      >
        Nutrition breakdown
        {/* One phrase beside the heading, however narrow the page. */}
        <span className="text-sm font-medium whitespace-nowrap text-muted-foreground">
          {blocked > 0 ? `${blocked} to fix` : nutrition.servings ? "all counted" : "needs servings"}
        </span>
        <ChevronDown
          aria-hidden="true"
          className="size-4 shrink-0 transition-transform group-open:rotate-180"
        />
      </summary>
      <p className={NOTE}>
        Each ingredient is weighed and counted as a USDA food. A food chosen here holds for every
        recipe that uses the ingredient, and one that doesn&rsquo;t matter to the figure, like a
        garnish, can be left out. An amount that can&rsquo;t be weighed - a can, a bunch - is fixed by
        editing the recipe to give a weight.
      </p>
      {!nutrition.servings && (
        <p className={NOTE}>
          The recipe doesn&rsquo;t say how many it serves, so there is nothing to divide by.{" "}
          <TextLink render={<Link to={`/recipes/${recipeId}/edit`} />}>Add the servings</TextLink>.
        </p>
      )}
      <ul aria-label="Nutrition breakdown" className="m-0 list-none p-0">
        {measured.map((line) => {
          const recipeSide = line.issue !== null && RECIPE_SIDE.has(line.issue);
          const isMarked = String(line.ingredient_id) === marked;
          return (
            <li
              key={line.ingredient_id}
              className={cn(
                // The food takes the whole line on a phone, and what it counts
                // and the way to fix it share the one under it.
                "grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-4 gap-y-1",
                "border-t border-border py-2.5 phone:grid-cols-[minmax(0,1fr)_auto]",
                // The ingredient list's mark, for the line a "Needs a look"
                // link was followed here for.
                isMarked && MARKED_ROW,
              )}
              ref={isMarked ? markedRef : undefined}
              // Not in the tab order - the row is not a control. It takes
              // focus only because the app sent the reader to it.
              tabIndex={isMarked ? -1 : undefined}
              aria-current={isMarked ? "true" : undefined}
            >
              <span className="flex min-w-0 flex-col gap-0.5 phone:col-span-full">
                {line.ingredient_key ? (
                  <TextLink
                    className="font-semibold wrap-anywhere"
                    render={<Link to={`/ingredients/${line.ingredient_key}`} />}
                  >
                    {line.name}
                  </TextLink>
                ) : (
                  <span className="font-semibold wrap-anywhere text-foreground">{line.name}</span>
                )}
                {/* Which food it was counted as: the only way to see a wrong one. */}
                <span className="text-sm wrap-anywhere text-muted-foreground">
                  {line.skipped ? "Not counted" : line.food ? line.food.description : "No food chosen"}
                  {line.hand_picked && <span className="text-success-text"> · your choice</span>}
                </span>
              </span>
              <span
                className={cn(
                  "text-right text-sm whitespace-nowrap text-muted-foreground tabular-nums",
                  "phone:text-left",
                )}
              >
                {line.skipped ? null : line.nutrients && line.grams !== null ? (
                  `${whole(line.grams)} g · ${whole(line.nutrients.kcal)} kcal`
                ) : (
                  <Badge variant="warning">{ISSUE_LABELS[line.issue ?? "no_food"]}</Badge>
                )}
              </span>
              <span className="flex justify-end gap-2">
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
        <p className={cn(NOTE, "mt-3")}>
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
        <p className="pb-3 text-sm text-muted-foreground">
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
        <button type="button" className={PICKER_SKIP} onClick={() => onPick(null)}>
          Don&rsquo;t count this ingredient
        </button>
        {ingredientKey && (
          <Link className={PICKER_SKIP} to={`/ingredients/${ingredientKey}`}>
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
  layout,
  inputRef,
  children,
}: {
  line: Pick<NutritionLine, "key" | "food">;
  onPick: (food: FoodChoice) => void;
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
          <InlineResults
            search={search}
            items={found}
            row={(food) => (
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
            )}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <div className={PICKER_SEARCH}>
        <Input
          ref={inputRef}
          aria-label="Search foods"
          placeholder="Search USDA foods…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className={PICKER_LIST}>
        {found.map((food) => {
          const chosen = food.fdc_id === line.food?.fdc_id;
          return (
            <button
              key={food.fdc_id}
              type="button"
              className={cn(PICKER_ROW, chosen && PICKER_CHOSEN)}
              aria-pressed={chosen}
              onClick={() => onPick(food)}
            >
              <span className={PICKER_DESCRIPTION}>{food.description}</span>
              <span className={PICKER_FIGURE}>{whole(food.per_100g.kcal)} kcal / 100 g</span>
            </button>
          );
        })}
        {found.length === 0 && <p className={PICKER_NOTE}>{empty}</p>}
        {children}
      </div>
    </>
  );
}
