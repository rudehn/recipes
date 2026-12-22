import { TextLink } from "@rudehn/ui";
import { Fragment, useState } from "react";
import { Link } from "react-router-dom";

import type { GroceryItem, GroceryRecipeUse } from "../../api";
import { recipeIngredientPath } from "../../recipeLink";
import { DETAIL, TEXT_BUTTON } from "./styles";

/**
 * The recipes asking for a line, one entry each.
 *
 * Grouped by recipe id rather than by title: two recipes can share a name, and
 * merging them would send both links to whichever one came first. The ids of
 * every ingredient row this recipe contributed travel with the link, because a
 * recipe can call for the same canonical ingredient more than once - "kosher
 * salt" and "salt" are one grocery line - and the cook wants to see both.
 */
function usedBy(uses: readonly GroceryRecipeUse[]) {
  const byRecipe = new Map<number, { title: string; ingredientIds: number[] }>();
  for (const use of uses) {
    const recipe = byRecipe.get(use.recipe_id);
    if (recipe) recipe.ingredientIds.push(use.ingredient_id);
    else byRecipe.set(use.recipe_id, { title: use.recipe_title, ingredientIds: [use.ingredient_id] });
  }
  return [...byRecipe].map(([id, recipe]) => ({ id, ...recipe }));
}

/**
 * "for Curry, Tacos": why a line is here, each recipe a link opened on this
 * ingredient. Past two it names the first and how many more, which open in
 * place. A line no recipe asks for is a staple that has run out.
 */
export function Uses({ item, all = false }: { item: GroceryItem; all?: boolean }) {
  const [open, setOpen] = useState(all);
  const recipes = usedBy(item.uses);
  if (recipes.length === 0) {
    if (!item.from_pantry) return null;
    return (
      <p className={DETAIL}>{item.status === "to_buy" ? "Staple, out of stock" : "Staple"}</p>
    );
  }
  const shown = open || recipes.length <= 2 ? recipes : recipes.slice(0, 1);
  const rest = recipes.length - shown.length;
  return (
    <p className={DETAIL}>
      {item.from_pantry ? "Staple, for " : "for "}
      {shown.map((recipe, i) => (
        <Fragment key={recipe.id}>
          {i > 0 && ", "}
          <TextLink
            className="text-inherit no-underline hover:underline"
            render={<Link to={recipeIngredientPath(recipe.id, recipe.ingredientIds)} />}
            // The title alone is ambiguous read out of the row: a list of a
            // dozen "Curry" links, each opening the recipe somewhere else. It
            // stays the start of the name so saying "Curry" still picks it.
            aria-label={`${recipe.title}, at ${item.name}`}
          >
            {recipe.title}
          </TextLink>
        </Fragment>
      ))}
      {rest > 0 && (
        <>
          {" and "}
          <button
            type="button"
            className={TEXT_BUTTON}
            aria-label={`${rest} more for ${item.name}`}
            onClick={() => setOpen(true)}
          >
            {rest} more
          </button>
        </>
      )}
    </p>
  );
}
