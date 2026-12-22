import { Alert, Button, EmptyState, cn } from "@rudehn/ui";
import { CalendarPlus, CircleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { api, type CostLine, type FoodChoice, type Meal, type NutritionLine } from "../api";
import { AddToPlan } from "../components/detail/AddToPlan";
import { IngredientsCard } from "../components/detail/IngredientsCard";
import { MoreActions, RecipeActions } from "../components/detail/RecipeActions";
import { RecipeHeader } from "../components/detail/RecipeHeader";
import { StepsCard } from "../components/detail/StepsCard";
import { SummaryCards } from "../components/detail/SummaryCards";
import { FoodPickerModal, NutritionBreakdown } from "../components/Nutrition";
import { MEAL_LABELS } from "../components/planner/plan";
import { ProductPickerModal } from "../components/ProductPicker";
import { DescriptionParagraphs } from "../components/RecipeBits";
import { toISODate } from "../dates";
import { below, PHONE } from "../layout";
import { dayName, planMark, planWindow } from "../recipeDetail";
import { highlightedIngredients, highlightedNutritionLine } from "../recipeLink";
import { smoothly } from "../smoothly";
import { recipeSteps } from "../steps";
import { useAction } from "../useAction";
import { useDialogData } from "../useDialogData";
import { useLoad } from "../useLoad";
import { useMediaQuery } from "../useMediaQuery";

/**
 * Bring a row the app sent the cook to into view, and give it focus.
 *
 * Scrolled and focused, not just tinted: the ingredients and the nutrition
 * breakdown sit below the photo, often past the fold on a phone, where a
 * highlight nobody scrolls to is no answer at all - and focus is what carries
 * the same arrival to a screen reader. The scroll is separate from the focus
 * because focus() alone leaves the row wherever the browser likes, usually
 * flush against an edge.
 *
 * Only when it is actually out of view. Centring a row the cook can already
 * see would scroll the page for nothing, and take the recipe's title under
 * the sticky header on the way. What counts as out of view is the row's own
 * scroll-margins, so the stylesheet keeps the one measurement of the header
 * that hides the top of the page, and of a phone's tab bar that hides the
 * foot; the same margins keep the scroll itself clear of both. Not at all
 * when `scroll` is false, because the reader has already moved the page.
 */
function bringIntoView(row: HTMLElement, scroll: boolean) {
  const style = getComputedStyle(row);
  const clearOfHeader = parseFloat(style.scrollMarginTop) || 0;
  const clearOfTabBar = parseFloat(style.scrollMarginBottom) || 0;
  const box = row.getBoundingClientRect();
  if (scroll && (box.top < clearOfHeader || box.bottom > window.innerHeight - clearOfTabBar)) {
    row.scrollIntoView({ block: "center" });
  }
  row.focus({ preventScroll: true });
}

/** "Thu Dec 17, lunch": where an add puts the recipe. */
function slot(date: string, meal: Meal): string {
  return `${dayName(date)}, ${MEAL_LABELS[meal].toLowerCase()}`;
}

/** The keys a browser scrolls the page with. */
const SCROLLING_KEYS = new Set([" ", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"]);

/** Whether a key pressed here goes into a field rather than to the page. */
function typingIn(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/**
 * Where the page was opened from: Home, or the recipe list, search and all, so
 * going back finds it as it was. The plain list when opened any other way.
 */
function backTo(state: unknown): string {
  const from = (state as { from?: unknown } | null)?.from;
  if (typeof from !== "string") return "/recipes";
  return from === "/" || from.startsWith("/recipes") ? from : "/recipes";
}

export default function RecipeDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const phone = useMediaQuery(below(PHONE));
  const { data: recipe, error, reload } = useLoad(
    useCallback(() => api.getRecipe(Number(id)), [id]),
  );
  // Absent for a household without pricing, and absent again if Kroger is
  // unreachable: a recipe page without a price is the ordinary page, so a
  // failure here is not reported.
  const {
    data: cost,
    loading: costLoading,
    reload: reloadCost,
  } = useLoad(
    useCallback(() => api.recipeCost(Number(id)), [id]),
  );
  // Bundled on the server, so always answered; a failure here is the server's,
  // and the recipe is still worth showing without it.
  const {
    data: nutrition,
    loading: nutritionLoading,
    reload: reloadNutrition,
  } = useLoad(
    useCallback(() => api.recipeNutrition(Number(id)), [id]),
  );
  // Only for the mark under the title: a plan that cannot be read leaves the
  // mark off, and the recipe is the same recipe without it. `plan.reload` is
  // for after the recipe is added to the plan.
  const plan = useLoad(
    useCallback(() => {
      const days = planWindow(toISODate(new Date()));
      return api.listMealPlan(days.start, days.end);
    }, []),
  );
  // Arriving from "Needs a look" on the recipes page: the ingredient whose
  // nutrition is held up, so the breakdown opens at its line - opened even
  // when the figure is complete and it would otherwise stay folded, since a
  // fix made in another tab can leave the link pointing at a line that is
  // fine now, which is still the line the reader came for.
  const nutritionLine = highlightedNutritionLine(params);
  const markedNutritionLine = useRef<HTMLLIElement | null>(null);
  const [explaining, setExplaining] = useState(() => nutritionLine !== null);
  const [choosingFor, setChoosingFor] = useState<NutritionLine | null>(null);
  const [pricingFor, setPricingFor] = useState<CostLine | null>(null);
  // Each picker keeps its line while it slides out.
  const foodDialog = useDialogData(choosingFor);
  const productDialog = useDialogData(pricingFor);
  const nutritionSection = useRef<HTMLDetailsElement | null>(null);
  const action = useAction();
  // Cook-time scaling of the displayed ingredient amounts: undefined until
  // the stepper is touched, null while its field is cleared.
  const [scaledServings, setScaledServings] = useState<number | null>();
  // What the last Add to plan did, said under the actions once the chooser has
  // closed: added, or failed after the chooser was closed, where the chooser's
  // own message cannot be seen. Cleared when it opens again, so the next add
  // is announced afresh even when it says the same thing.
  const [added, setAdded] = useState({ text: "", failed: false });
  // A copy on its way: the ref answers a second tap in the same tick, before
  // the state has drawn the menu item disabled.
  const duplicatingNow = useRef(false);
  const [duplicating, setDuplicating] = useState(false);

  // Arriving from a grocery line: the ingredients that line stood for, so the
  // cook lands on the one they tapped instead of hunting a list of twenty.
  const highlighted = useMemo(() => highlightedIngredients(params), [params]);
  const firstHighlighted = useRef<HTMLLIElement | null>(null);

  // Where a marked row lands depends on everything above it, and the plan
  // mark and the cost and nutrition cards arrive after the recipe: a row
  // judged in view before them is pushed down, under a phone's tab bar or off
  // the screen, once they land. So the page waits until each has answered,
  // with data or an error, so a failed or pricing-off load never holds it up.
  const settled = recipe !== null && !plan.loading && !costLoading && !nutritionLoading;

  // A reader who scrolls while the page waits has taken the page over: the row
  // is still marked and focused, but the page stays where they put it. Reset
  // for each arrival. A wheel, a finger, or a key that scrolls the page when
  // it is not being typed into a field or kept by a control.
  const readerScrolled = useRef(false);
  useEffect(() => {
    readerScrolled.current = false;
    const tookOver = () => (readerScrolled.current = true);
    const pressed = (event: KeyboardEvent) => {
      // A control that keeps the key for itself (a menu's arrows, Space on a
      // toggle) prevents the browser's scroll, so the page did not move.
      if (event.defaultPrevented || !SCROLLING_KEYS.has(event.key)) return;
      if (!typingIn(event.target)) tookOver();
    };
    window.addEventListener("wheel", tookOver, { passive: true });
    window.addEventListener("touchmove", tookOver, { passive: true });
    window.addEventListener("keydown", pressed);
    return () => {
      window.removeEventListener("wheel", tookOver);
      window.removeEventListener("touchmove", tookOver);
      window.removeEventListener("keydown", pressed);
    };
  }, [highlighted, nutritionLine]);

  // And the scrollbar, which says nothing but the scroll itself. The browser
  // scrolls too, though: arriving from far down a long list, it pulls the
  // page up to fit the new one before the recipe is drawn. So only a scroll
  // that moves the page from where it was once the recipe was drawn is the
  // reader's; the page only grows from there while it waits, so the browser
  // has nothing more to pull up.
  const drawn = recipe !== null;
  useEffect(() => {
    if (!drawn) return;
    const drawnAt = window.scrollY;
    const moved = () => {
      if (window.scrollY !== drawnAt) readerScrolled.current = true;
    };
    window.addEventListener("scroll", moved, { passive: true });
    return () => window.removeEventListener("scroll", moved);
  }, [drawn, highlighted, nutritionLine]);

  // The marked ingredient. Once per arrival: the plan, cost and nutrition
  // reload after changes made on this page, and the page must not jump back
  // to the row each time.
  const broughtRows = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const row = firstHighlighted.current;
    if (!settled || !row || broughtRows.current === highlighted) return;
    broughtRows.current = highlighted;
    bringIntoView(row, !readerScrolled.current);
  }, [settled, highlighted]);

  // The marked nutrition line, the same way. Once per arrival matters here
  // too: the nutrition reloads after every food chosen, and taking the focus
  // each time would pull it off the button the food picker hands it back to.
  const broughtIntoView = useRef<string | null>(null);
  useEffect(() => {
    const line = markedNutritionLine.current;
    if (!settled || !line || broughtIntoView.current === nutritionLine) return;
    broughtIntoView.current = nutritionLine;
    bringIntoView(line, !readerScrolled.current);
  }, [settled, nutrition, nutritionLine]);

  // Two ways to get here that want different offers: a recipe that is not
  // there, where the only move is back to the list, and a server that could
  // not be asked, where the answer may well be different in a moment. Both are
  // on screen because the message is the server's and we cannot reliably tell
  // them apart from it.
  if (error && !recipe) {
    return (
      <EmptyState
        icon={<CircleAlert aria-hidden="true" />}
        title={error}
        actions={
          <>
            <Button variant="primary" onClick={reload}>
              Try again
            </Button>
            <Button variant="outline" render={<Link to="/recipes" />}>
              Back to recipes
            </Button>
          </>
        }
        role="alert"
      />
    );
  }
  if (!recipe) return null;

  const steps = recipeSteps(recipe.instructions);
  const shownServings = scaledServings === undefined ? recipe.servings : scaledServings;
  // Cook mode shows the amounts the stepper is showing, so a doubled recipe
  // is not cooked from the single quantities.
  const cookLink =
    steps.length === 0
      ? null
      : scaledServings != null && scaledServings !== recipe.servings
        ? `/recipes/${recipe.id}/cook?servings=${scaledServings}`
        : `/recipes/${recipe.id}/cook`;
  const today = toISODate(new Date());
  const mark = plan.data && planMark(plan.data, recipe.id, today, phone);

  /** Open the breakdown and bring it into view, from the per-serving card. */
  function explainNutrition() {
    setExplaining(true);
    nutritionSection.current?.scrollIntoView({ behavior: smoothly(), block: "start" });
  }

  async function chooseFood(food: FoodChoice | null) {
    const line = foodDialog.data;
    if (!line) return;
    setChoosingFor(null);
    if (await action.run(() => api.chooseFood(line.key, food?.fdc_id ?? null))) reloadNutrition();
  }

  /** Pin a product, or say the ingredient is not to be priced. The grocery list's correction. */
  async function pickProduct(productId: string | null) {
    const line = productDialog.data;
    if (!line) return;
    setPricingFor(null);
    if (await action.run(() => api.setMatch(line.key, productId))) reloadCost();
  }

  async function forgetProduct() {
    const line = productDialog.data;
    if (!line) return;
    setPricingFor(null);
    if (await action.run(() => api.forgetMatch(line.key))) reloadCost();
  }

  async function forgetFood(line: NutritionLine) {
    if (await action.run(() => api.forgetFood(line.key))) reloadNutrition();
  }

  /**
   * Copy the recipe, and open the copy to be changed: a copy is made to be
   * different. Once at a time: the menu closes on the tap and can be opened
   * and tapped again before the copy is back, which would make two.
   */
  async function duplicate() {
    if (duplicatingNow.current) return;
    duplicatingNow.current = true;
    setDuplicating(true);
    let copy: { id: number } | undefined;
    const done = await action.run(async () => {
      copy = await api.duplicateRecipe(recipe!.id);
    });
    duplicatingNow.current = false;
    setDuplicating(false);
    if (done && copy) navigate(`/recipes/${copy.id}/edit`);
  }

  /** Asked for once already, in the dialog. */
  async function remove() {
    if (await action.run(() => api.deleteRecipe(recipe!.id))) navigate("/recipes");
  }

  function addedToPlan(date: string, meal: Meal) {
    setAdded({ text: `Added to ${slot(date, meal)}.`, failed: false });
    plan.reload();
  }

  const more = (
    <MoreActions
      title={recipe.title}
      duplicating={duplicating}
      onDuplicate={duplicate}
      onDelete={remove}
    />
  );

  return (
    <>
      <RecipeHeader
        recipe={recipe}
        phone={phone}
        backTo={backTo(location.state)}
        mark={mark}
        notice={
          // Under the way back, where it is seen whichever action failed.
          action.error && (
            <Alert variant="destructive" className="max-w-none">
              {action.error}
            </Alert>
          )
        }
        more={more}
        actions={
          <>
            <RecipeActions
              recipe={recipe}
              cookLink={cookLink}
              phone={phone}
              more={more}
              addToPlan={
                <AddToPlan
                  recipe={recipe}
                  today={today}
                  onOpen={() => setAdded({ text: "", failed: false })}
                  onAdded={addedToPlan}
                  onFailedClosed={(date, meal) =>
                    setAdded({
                      text: `Couldn't add it to ${slot(date, meal)}. Try again.`,
                      failed: true,
                    })
                  }
                  trigger={
                    <Button variant="secondary">
                      <CalendarPlus aria-hidden="true" />
                      Add to plan
                    </Button>
                  }
                />
              }
            />
            {/* In the page from the start, so a screen reader is listening
                when it fills; beside the button, where a phone has scrolled
                to, so a failure is seen there too. */}
            <p
              role="status"
              className={cn(
                "m-0 mt-2 text-sm empty:mt-0",
                added.failed ? "text-destructive-text" : "text-muted-foreground",
              )}
            >
              {added.text}
            </p>
          </>
        }
        cards={
          <SummaryCards
            cost={cost}
            nutrition={nutrition}
            shownServings={scaledServings ?? recipe.servings}
            recipeServings={recipe.servings}
            phone={phone}
            onExplain={explainNutrition}
          />
        }
      />

      {recipe.description.trim() && (
        // Not on the board, and kept: the recipe's own words, as written, at a
        // readable measure rather than the page's full width, as the
        // breakdown's notes are.
        <div className="mb-6 flex max-w-prose flex-col gap-3 text-muted-foreground">
          <DescriptionParagraphs text={recipe.description} className="m-0 whitespace-pre-line" />
        </div>
      )}

      {/* Side by side, equal, once both have room; stacked below that. */}
      <div className="mb-8 grid items-start gap-5 lg:grid-cols-2 phone:mb-6 phone:gap-3">
        <IngredientsCard
          recipe={recipe}
          cost={cost}
          shownServings={shownServings}
          onServings={setScaledServings}
          highlighted={highlighted}
          firstHighlightedRef={firstHighlighted}
          onPrice={setPricingFor}
          phone={phone}
        />
        <StepsCard steps={steps} tags={recipe.tags} meals={recipe.meals} />
      </div>

      {nutrition && (
        <NutritionBreakdown
          nutrition={nutrition}
          recipeId={recipe.id}
          // Open by itself when there is something to fix: the header has
          // already said the figure is missing, and the reasons are the answer.
          open={explaining || (nutrition.per_serving === null && nutrition.total_lines > 0)}
          onToggle={setExplaining}
          onChoose={setChoosingFor}
          onForget={forgetFood}
          sectionRef={nutritionSection}
          marked={nutritionLine}
          markedRef={markedNutritionLine}
        />
      )}

      {productDialog.data && (
        <ProductPickerModal
          {...productDialog.dialog}
          line={productDialog.data}
          ingredientKey={productDialog.data.key}
          onPick={pickProduct}
          onForget={forgetProduct}
          onClose={() => setPricingFor(null)}
        />
      )}

      {foodDialog.data && (
        <FoodPickerModal
          {...foodDialog.dialog}
          line={foodDialog.data}
          ingredientKey={foodDialog.data.ingredient_key}
          recipeId={recipe.id}
          onPick={chooseFood}
          onClose={() => setChoosingFor(null)}
        />
      )}
    </>
  );
}
