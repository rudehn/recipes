import { Badge, TextLink, cn } from "@rudehn/ui";
import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { imageUrl, type Recipe } from "../../api";
import { metaLine } from "../../recipeDetail";
import { RecipePhoto } from "../RecipeBits";
import { COMFORTABLE, EditLink } from "./RecipeActions";

/**
 * The top of the recipe page: the way back, the photo, and beside it the
 * title, its times and source, where it sits on the plan, the actions and
 * the summary cards. On a phone the photo runs edge to edge above the rest,
 * and Edit and the more-actions menu move up beside the way back.
 */
export function RecipeHeader({
  recipe,
  phone,
  backTo,
  mark,
  notice,
  more,
  actions,
  cards,
}: {
  recipe: Recipe;
  phone: boolean;
  /** The recipe list, with the search the recipe was opened from. */
  backTo: string;
  /** Where the recipe sits on the plan, or null. */
  mark: string | null;
  /** What went wrong with an action, under the way back. */
  notice: ReactNode;
  /** The more-actions menu, which a phone puts in the top row. */
  more: ReactNode;
  actions: ReactNode;
  cards: ReactNode;
}) {
  const meta = metaLine(recipe);
  const hasPhoto = imageUrl(recipe.image_filename) !== null;

  // As tall as a control, so the arrow and its word are easy to hit. The row
  // it is in rises by the space above its text, so the word, not the box,
  // lines up with the top of the page.
  const back = (
    <TextLink
      className="inline-flex min-h-(--control-height-comfortable) items-center gap-1.5 self-start text-sm font-medium no-underline hover:underline"
      render={<Link to={backTo} />}
    >
      <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
      Recipes
    </TextLink>
  );

  return (
    <header className="mb-8 flex flex-col gap-2 phone:mb-6">
      <div className={cn("-mt-3 flex items-center justify-between gap-2", COMFORTABLE)}>
        {back}
        {phone && (
          // Pulled out by the icon buttons' own padding, so the menu's dots
          // line up with the page's edge.
          <div className="-mr-2 flex items-center">
            <EditLink recipeId={recipe.id} iconOnly />
            {more}
          </div>
        )}
      </div>
      {notice}
      <div className="flex items-start gap-8 phone:flex-col phone:items-stretch phone:gap-4">
        {hasPhoto && (
          // A fixed column beside the text, narrower on a tablet so the text
          // keeps its room; on a phone the page's padding is taken back so the
          // photo meets both edges of the screen.
          <div className="w-64 shrink-0 lg:w-80 phone:-mx-4 phone:w-auto">
            <RecipePhoto
              recipe={recipe}
              capToFile={phone}
              className="aspect-4/3 rounded-lg phone:aspect-video phone:rounded-none"
            />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h1 className="m-0 font-sans text-2xl font-semibold tracking-tight break-words text-foreground">
            {recipe.title}
          </h1>
          {(meta || recipe.source_url) && (
            <p className="m-0 text-base text-pretty text-muted-foreground phone:text-sm">
              {meta && <span>{meta}</span>}
              {recipe.source_url && (
                <>
                  {/* On a phone the source has a line of its own. */}
                  {meta && (phone ? <br /> : " · ")}
                  from{" "}
                  {/* Someone else's site, so a new tab: the recipe stays open
                      here, and noopener noreferrer hand the other page nothing
                      of this one. */}
                  <TextLink href={recipe.source_url} target="_blank" rel="noopener noreferrer">
                    {recipe.source_label || recipe.source_url}
                  </TextLink>
                </>
              )}
            </p>
          )}
          {mark && (
            <Badge variant="info" className="self-start">
              {mark}
            </Badge>
          )}
          <div className="mt-1">{actions}</div>
          {cards}
        </div>
      </div>
    </header>
  );
}
