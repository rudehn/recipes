import { Badge, TextLink, cn } from "@rudehn/ui";
import type { ReactNode } from "react";

import { imageUrl, type Recipe } from "../../api";
import { metaParts } from "../../recipeDetail";
import { BackLink } from "../BackLink";
import { RecipePhoto } from "../RecipeBits";
import { COMFORTABLE, EditLink } from "./RecipeActions";
import { FULL_BLEED } from "./styles";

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
  /** Home, or the recipe list with the search the recipe was opened from. */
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
  const meta = metaParts(recipe);
  const hasPhoto = imageUrl(recipe.image_filename) !== null;

  return (
    <header className="@container mb-8 flex flex-col gap-2 phone:mb-6">
      {/* Raised by the space above the back link's text, so the word, not
          its box, lines up with the top of the page. */}
      <div className={cn("-mt-3 flex items-center justify-between gap-2", COMFORTABLE)}>
        <BackLink to={backTo}>{backTo === "/" ? "Home" : "Recipes"}</BackLink>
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
      {/* Three shapes. Wide: the photo beside one column holding everything
          else, as the board draws it. A phone: one column, the photo first.
          Between the two, where a column beside the photo is too narrow for
          the actions in one row and the cards in two readable halves: the
          title, times and plan mark beside the photo, and the actions and
          cards below both at the full width. Measured on the header rather
          than the window, since what matters is the room the text gets. */}
      <div
        className={cn(
          "grid items-start gap-x-8 gap-y-3",
          hasPhoto ? "grid-cols-[--spacing(64)_minmax(0,1fr)]" : "grid-cols-1",
          "@wide-header:flex",
          "phone:flex phone:flex-col phone:items-stretch phone:gap-4",
        )}
      >
        {hasPhoto && (
          // A fixed column beside the text, narrower on a tablet so the text
          // keeps its room; on a phone the page's padding is taken back so the
          // photo meets both edges of the screen. Never wider than its file
          // anywhere: in the column a small one keeps to the column's start,
          // in line with the way back; on a phone it is centred.
          <div className={cn("w-64 shrink-0 lg:w-80 phone:w-auto", FULL_BLEED)}>
            <RecipePhoto
              recipe={recipe}
              capToFile
              className={cn(
                "mx-0 aspect-4/3 rounded-lg",
                "phone:mx-auto phone:aspect-video phone:rounded-none",
              )}
            />
          </div>
        )}
        {/* One column when wide or on a phone; between the two its parts are
            the grid's own, so the actions and cards can take the full width. */}
        <div className="contents min-w-0 flex-1 flex-col gap-3 @wide-header:flex phone:flex">
          <div className="flex min-w-0 flex-col gap-3">
            {/* The Recipes page's title size where the column is wide, as the
                board draws it; a step down where it is narrow, beside the
                photo or on a phone, where a long title would take the screen. */}
            <h1
              className={cn(
                "m-0 font-sans text-2xl font-semibold tracking-tight break-words text-foreground",
                "@wide-header:text-3xl",
              )}
            >
              {recipe.title}
            </h1>
            {(meta.length > 0 || recipe.source_url) && (
              // Each part leads with its separator, in a box as wide as the
              // space the parts are pulled out into and the line clips: a part
              // that starts a line has its separator cut off, so no line ends
              // on a lone dot or starts with one.
              <p className="m-0 overflow-x-clip text-base text-pretty text-muted-foreground phone:text-sm">
                <span className="-ml-4 block">
                  {meta.map((part, i) => (
                    <MetaPart key={part} first={i === 0}>
                      {part}
                    </MetaPart>
                  ))}
                  {recipe.source_url && (
                    <>
                      {/* On a phone the source has a line of its own. */}
                      {meta.length > 0 && phone && <br />}
                      {/* One part, so "from" goes down with its site rather
                          than ending the line above alone. */}
                      <MetaPart first={meta.length === 0}>
                        {meta.length > 0 ? "from" : "From"}{" "}
                        {/* Someone else's site, so a new tab: the recipe stays
                            open here, and noopener noreferrer hand the other
                            page nothing of this one. */}
                        <TextLink
                          href={recipe.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {recipe.source_label || recipe.source_url}
                        </TextLink>
                      </MetaPart>
                    </>
                  )}
                </span>
              </p>
            )}
            {mark && (
              <Badge variant="info" className="self-start">
                {mark}
              </Badge>
            )}
          </div>
          <div className="col-span-full mt-1">{actions}</div>
          {/* Hidden when there are no cards, so it adds no gap of its own. */}
          <div className="col-span-full empty:hidden">{cards}</div>
        </div>
      </div>
    </header>
  );
}

/** One part of the line under the title, led by its separator; the first by a blank as wide. */
function MetaPart({ first, children }: { first: boolean; children: ReactNode }) {
  return (
    <span className="inline-block">
      <span aria-hidden="true" className="inline-block w-4 text-center">
        {first ? "" : "·"}
      </span>
      {/* The dot is for the eye; a screen reader is given a pause instead,
          so the parts are not read run together. */}
      {!first && <span className="sr-only">, </span>}
      {children}
    </span>
  );
}
