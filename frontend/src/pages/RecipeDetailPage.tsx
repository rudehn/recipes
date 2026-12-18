import { Alert, Badge, Button, Card, CardHeader, EmptyState, PageHeader } from "@rudehn/ui";
import { CircleAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { api, type CostLine, type FoodChoice, type NutritionLine } from "../api";
import { FoodPickerModal, NutritionBreakdown, NutritionStatus } from "../components/Nutrition";
import { ProductPickerModal } from "../components/ProductPicker";
import { NoteMark } from "../components/NoteMark";
import { MEAL_LABELS } from "../components/planner/plan";
import { DescriptionParagraphs, RecipePhoto } from "../components/RecipeBits";
import { ISSUE_LABELS } from "../issues";
import { formatQuantity } from "../quantity";
import { highlightedIngredients, highlightedNutritionLine } from "../recipeLink";
import { recipeSteps } from "../steps";
import { useAction } from "../useAction";
import { useDialogData } from "../useDialogData";
import { useLoad } from "../useLoad";

const money = (n: number) => `$${n.toFixed(2)}`;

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
 * scroll-margin, so the stylesheet keeps the one measurement of the header
 * that hides the top of the page.
 */
function bringIntoView(row: HTMLElement) {
  const clearOfHeader = parseFloat(getComputedStyle(row).scrollMarginTop) || 0;
  const box = row.getBoundingClientRect();
  if (box.top < clearOfHeader || box.bottom > window.innerHeight) {
    row.scrollIntoView({ block: "center" });
  }
  row.focus({ preventScroll: true });
}

export default function RecipeDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: recipe, error, reload } = useLoad(
    useCallback(() => api.getRecipe(Number(id)), [id]),
  );
  // Absent for a household without pricing, and absent again if Kroger is
  // unreachable: a recipe page without a price is the ordinary page, so a
  // failure here is not reported.
  const { data: cost, reload: reloadCost } = useLoad(
    useCallback(() => api.recipeCost(Number(id)), [id]),
  );
  // Bundled on the server, so always answered; a failure here is the server's,
  // and the recipe is still worth showing without it.
  const { data: nutrition, reload: reloadNutrition } = useLoad(
    useCallback(() => api.recipeNutrition(Number(id)), [id]),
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
  // Cook-time scaling of the displayed ingredient amounts.
  const [scaledServings, setScaledServings] = useState<number | null>(null);

  // Arriving from a grocery line: the ingredients that line stood for, so the
  // cook lands on the one they tapped instead of hunting a list of twenty.
  const highlighted = useMemo(() => highlightedIngredients(params), [params]);
  const firstHighlighted = useRef<HTMLLIElement | null>(null);

  // The marked ingredient, once the recipe is on screen.
  useEffect(() => {
    if (firstHighlighted.current) bringIntoView(firstHighlighted.current);
  }, [recipe, highlighted]);

  // The marked nutrition line, once both the recipe and its nutrition are on
  // screen, which arrive separately. Once per arrival: the nutrition reloads
  // after every food chosen, and taking the focus each time would pull it off
  // the button the food picker hands it back to.
  const broughtIntoView = useRef<string | null>(null);
  useEffect(() => {
    const line = markedNutritionLine.current;
    if (!line || broughtIntoView.current === nutritionLine) return;
    broughtIntoView.current = nutritionLine;
    bringIntoView(line);
  }, [recipe, nutrition, nutritionLine]);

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

  const costFactor =
    scaledServings != null && recipe?.servings ? scaledServings / recipe.servings : 1;
  const costLines = new Map((cost?.lines ?? []).map((l) => [l.ingredient_id, l]));

  const steps = recipeSteps(recipe.instructions);
  // Cook mode shows the amounts the stepper is showing, so a doubled recipe
  // is not cooked from the single quantities.
  const cookLink =
    scaledServings != null && scaledServings !== recipe.servings
      ? `/recipes/${recipe.id}/cook?servings=${scaledServings}`
      : `/recipes/${recipe.id}/cook`;

  // Undefined when the link named an ingredient this recipe no longer has,
  // which an edit between reading the grocery list and following it can do.
  // The recipe is still the right page, so it opens as it always would.
  const firstMarked = recipe.ingredients.find((ing) =>
    highlighted.has(String(ing.id)),
  )?.id;

  /** Open the breakdown and bring it into view, from the header's status line. */
  function explainNutrition() {
    setExplaining(true);
    nutritionSection.current?.scrollIntoView({ behavior: "smooth", block: "start" });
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

  async function handleDelete() {
    if (!window.confirm(`Delete “${recipe!.title}”? This also removes it from your meal plan.`)) {
      return;
    }
    if (await action.run(() => api.deleteRecipe(recipe!.id))) navigate("/recipes");
  }

  return (
    <>
      <PageHeader
        className="page-header"
        title={recipe.title}
        actions={
          <div className="page-actions">
            {steps.length > 0 && (
              <Button variant="primary" render={<Link to={cookLink} />}>
                Start cooking
              </Button>
            )}
            <Button
              variant="outline"
              render={<Link to={`/recipes/${recipe.id}/edit`} />}
            >
              Edit
            </Button>
            <Button variant="destructive" onClick={handleDelete}>
              Delete
            </Button>
          </div>
        }
      />

      {action.error && (
        <Alert variant="destructive" className="mb-4 max-w-none">
          {action.error}
        </Alert>
      )}

      <div className="detail-hero">
        {/* 4:3 beside the text; wider and shorter on a phone, where a 4:3
            photo the width of the screen left no recipe on the first screen. */}
        <RecipePhoto recipe={recipe} className="aspect-4/3 rounded-xl shadow-md phone:aspect-video" />
        <div>
          {recipe.description.trim() && (
            <div className="recipe-description">
              <DescriptionParagraphs text={recipe.description} />
            </div>
          )}
          {recipe.source_url && (
            // Someone else's site, so a new tab: the recipe stays open here,
            // and noopener noreferrer hand the other page nothing of this one.
            // The arrow says "leaves the app" to the eye; read aloud it would
            // only be "north east arrow".
            <p className="recipe-source">
              <a href={recipe.source_url} target="_blank" rel="noopener noreferrer">
                View original on {recipe.source_label}
                <span aria-hidden="true"> ↗</span>
              </a>
            </p>
          )}
          <div className="chips">
            {recipe.prep_minutes != null && (
              <Badge variant="info">Prep {recipe.prep_minutes} min</Badge>
            )}
            {recipe.cook_minutes != null && (
              <Badge variant="info">Cook {recipe.cook_minutes} min</Badge>
            )}
            {recipe.servings != null && <Badge>Serves {recipe.servings}</Badge>}
            {recipe.meals.map((meal) => (
              <Badge key={meal}>{MEAL_LABELS[meal]}</Badge>
            ))}
            {/* Tags are not a status, so no check: green only sets them
                apart from the facts. */}
            {recipe.tags.map((tag) => (
              <Badge key={tag} variant="success" icon={false}>
                {tag}
              </Badge>
            ))}
          </div>
          {cost && cost.priced > 0 && (
            // Coverage is part of the number, not a footnote: "$8.40" with
            // three ingredients unpriced reads exactly like "$8.40" priced in
            // full. Scaled with the stepper, since the shares scale with it.
            <p className="recipe-cost">
              <span className="total">est. {money(cost.total * costFactor)}</span>
              {cost.per_serving !== null && (
                <span className="per-serving">{money(cost.per_serving)} a serving</span>
              )}
              <span className="coverage">
                {cost.priced} of {cost.total_lines} ingredient
                {cost.total_lines === 1 ? "" : "s"} priced · {cost.store.name}
              </span>
            </p>
          )}
          {nutrition && <NutritionStatus nutrition={nutrition} onExplain={explainNutrition} />}
        </div>
      </div>

      <div className="detail-cols">
        <Card as="section">
          <CardHeader
            title="Ingredients"
            actions={
              recipe.servings != null ? (
                <div className="servings-stepper">
                  <button
                    aria-label="Fewer servings"
                    onClick={() =>
                      setScaledServings(
                        Math.max(1, (scaledServings ?? recipe.servings!) - 1),
                      )
                    }
                  >
                    −
                  </button>
                  <span>
                    {scaledServings ?? recipe.servings} serving
                    {(scaledServings ?? recipe.servings) === 1 ? "" : "s"}
                  </span>
                  <button
                    aria-label="More servings"
                    onClick={() =>
                      setScaledServings((scaledServings ?? recipe.servings!) + 1)
                    }
                  >
                    +
                  </button>
                </div>
              ) : undefined
            }
          />
          <ul className="ingredient-list">
            {recipe.ingredients.map((ing) => {
              const factor =
                scaledServings != null && recipe.servings
                  ? scaledServings / recipe.servings
                  : 1;
              const quantity = ing.quantity != null ? ing.quantity * factor : null;
              const marked = highlighted.has(String(ing.id));
              const costLine = costLines.get(ing.id!);
              // A second line of a product already charged a whole package:
              // costed in that package, so it names it rather than "$0.00".
              const packageOf =
                costLine?.in_package_of != null
                  ? recipe.ingredients.find((other) => other.id === costLine.in_package_of)
                  : undefined;
              return (
                <li
                  key={ing.id}
                  className={marked ? "highlighted" : undefined}
                  // Only the first gets the ref: a grocery line can point at
                  // two rows of one recipe, and scrolling to each in turn would
                  // land on the last rather than the first.
                  ref={marked && ing.id === firstMarked ? firstHighlighted : undefined}
                  // Not in the tab order - nothing here is a control. It takes
                  // focus only because the app sent the cook to this row.
                  tabIndex={marked ? -1 : undefined}
                  aria-current={marked ? "true" : undefined}
                >
                  <span className="qty">{formatQuantity(quantity, ing.unit)}</span>
                  {/* The name, and beside it what it costs: one column of the list,
                      so every name starts where the widest amount ends. */}
                  <span className="ingredient">
                    <span className="name">
                      {/* One flex item, so the mark flows with the words: a
                          word joiner keeps it on the line of the last one,
                          never on a line of its own. */}
                      <span>
                        {ing.name}
                        {ing.note && (
                          <>
                            {"\u2060"}
                            <NoteMark note={ing.note} name={ing.name} ingredientKey={ing.key} />
                          </>
                        )}
                      </span>
                      {ing.issue && (
                        // The reason this row will shop wrongly, where the fix
                        // is: the Edit button is at the top of the page.
                        <span className="issue-tag">{ISSUE_LABELS[ing.issue]}</span>
                      )}
                      {!ing.issue && costLine?.product && !costLine.product.in_stock && (
                        // Only a hand pick stays on an empty shelf: an automatic
                        // one is searched for again. Either way the row says so.
                        <span className="issue-tag">{ISSUE_LABELS.out_of_stock}</span>
                      )}
                    </span>
                    {costLine && costLine.cost !== null && (
                      <button
                        type="button"
                        className="line-cost"
                        // A whole package rather than the share used, because
                        // the amount could not be related to the package. Said
                        // in the row rather than folded silently into the total.
                        title={
                          packageOf
                            ? `Costed in the package priced for ${packageOf.name}: one package covers both`
                            : costLine.whole_package
                              ? "Priced as a whole package: the amount could not be related to it"
                              : undefined
                        }
                        aria-label={`${ing.name}: ${
                          packageOf
                            ? `in the same package as ${packageOf.name}`
                            : money(costLine.cost * factor)
                        }${
                          costLine.product ? `, ${costLine.product.description}` : ""
                        }. Choose a different product`}
                        onClick={() => setPricingFor(costLine)}
                      >
                        {packageOf ? (
                          <span className="whole">same package</span>
                        ) : (
                          <>
                            {money(costLine.cost * factor)}
                            {costLine.whole_package && <span className="whole"> whole</span>}
                          </>
                        )}
                      </button>
                    )}
                    {costLine && costLine.cost === null && ing.quantity != null && !ing.issue && (
                      // Nothing priced it. Without this the row would say
                      // nothing at all, and offer nothing to fix it with.
                      <button
                        type="button"
                        className="line-cost unmatched"
                        aria-label={`${ing.name}: not priced. Choose a product`}
                        onClick={() => setPricingFor(costLine)}
                      >
                        {costLine.hand_picked
                          ? "not priced"
                          : costLine.product
                            ? "no price"
                            : ISSUE_LABELS.no_match}
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
            {recipe.ingredients.length === 0 && (
              <li className="empty-note">No ingredients listed.</li>
            )}
          </ul>
        </Card>
        <Card as="section">
          <CardHeader title="Instructions" />
          <ol className="steps">
            {steps.map((step, i) => (
              <li key={i}>{step}</li>
            ))}
          </ol>
          {steps.length === 0 && <p className="empty-note">No instructions yet.</p>}
        </Card>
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
