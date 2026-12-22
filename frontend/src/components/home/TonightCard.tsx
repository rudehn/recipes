import { Button, Card, TextLink, cn } from "@rudehn/ui";
import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { imageUrl, type PlannedMeal, type RecipeCost } from "../../api";
import { formatDate, formatWeekday, fromISODate } from "../../dates";
import { cookPath, namesLine, tonightMeta, type TonightGroceries } from "../../home";
import { dayName } from "../../recipeDetail";
import { COMFORTABLE } from "../detail/RecipeActions";
import { RecipePhoto } from "../RecipeBits";
import { INLINE_LINK, LINE, holdDots } from "./styles";

/** What to say of a dinner: what it takes to cook it, and what is left to buy. */
export interface TonightDinner {
  meal: PlannedMeal;
  /** Dinners planned tonight after this one. */
  more: number;
  /** Null until it is known, or when there is no price to give. */
  cost: RecipeCost | null;
  /** What the list says of it, or null when it has no list that covers tonight. */
  toGet: TonightGroceries | null;
}

const HEADING = "m-0 font-sans font-semibold tracking-normal text-foreground";

/**
 * Tonight's dinner: the photo beside its title, what it takes, what is still
 * to get, and the way into cooking it. On a phone the photo goes on top.
 *
 * `dinner` is null for a night with nothing planned and undefined while the
 * plan is on its way, which is not the same thing and never reads as it. The
 * card is as tall as a usual dinner's from the start, so what arrives late
 * fills it rather than pushing the week down.
 */
export function TonightCard({
  today,
  dinner,
  failure,
}: {
  today: string;
  dinner: TonightDinner | null | undefined;
  /** In place of the dinner, when the plan could not be loaded. */
  failure: ReactNode;
}) {
  const headingId = useId();
  const date = fromISODate(today);
  const pending = !failure && dinner === undefined;
  const photo = dinner && imageUrl(dinner.meal.recipe.image_filename) !== null;

  return (
    <Card
      as="section"
      aria-labelledby={headingId}
      aria-busy={pending}
      className={cn(
        "flex min-h-89 min-w-0 overflow-hidden p-0 phone:flex-col",
        pending ? "phone:min-h-144" : "phone:min-h-0",
      )}
    >
      {(photo || pending) && (
        // Out of the flow, so the photo takes the text's height and never sets
        // it; a file smaller than the column sits centred in it at its own size.
        // Blank while the plan loads, so the words do not move when it arrives.
        <div className="relative w-85 shrink-0 bg-muted phone:h-50 phone:w-auto">
          {photo && (
            <RecipePhoto
              recipe={dinner.meal.recipe}
              capToFile
              decorative
              className="absolute inset-0 m-auto h-full"
            />
          )}
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-3 px-7 py-6 phone:p-4">
        <h2
          id={headingId}
          className="m-0 font-sans text-xs font-medium tracking-normal text-muted-foreground"
        >
          Tonight, {formatWeekday(date)} {formatDate(date)} · dinner
        </h2>
        {failure}
        {pending && <p className={LINE}>Loading…</p>}
        {!failure && dinner === null && (
          <>
            <h3 className={cn(HEADING, "text-3xl phone:text-2xl")}>Nothing planned tonight</h3>
            <div className={cn("mt-1", COMFORTABLE)}>
              <Button variant="primary" render={<Link to="/plan" />}>
                Open the plan
              </Button>
            </div>
          </>
        )}
        {!failure && dinner && <Dinner {...dinner} />}
      </div>
    </Card>
  );
}

function Dinner({ meal, more, cost, toGet }: TonightDinner) {
  const { recipe } = meal;
  const meta = tonightMeta(meal, cost);
  const recipeLink = <Link to={`/recipes/${recipe.id}`} state={{ from: "/" }} />;

  return (
    <>
      <h3 className={cn(HEADING, "text-3xl break-words text-pretty phone:text-2xl")}>
        <TextLink
          render={recipeLink}
          className={cn(
            "relative block text-foreground no-underline hover:underline",
            "after:absolute after:-inset-1.5 after:content-['']",
          )}
        >
          {recipe.title}
        </TextLink>
      </h3>
      {meta && <p className={LINE}>{holdDots(meta)}</p>}
      {more > 0 && (
        <p className={LINE}>
          <TextLink render={<Link to="/plan" />} className={INLINE_LINK}>
            And {more} more dinner{more === 1 ? "" : "s"} tonight
          </TextLink>
        </p>
      )}
      {toGet && <StillToGet {...toGet} />}
      <div className={cn("mt-auto flex flex-wrap gap-2", COMFORTABLE)}>
        <Button variant="primary" render={<Link to={cookPath(meal)} />}>
          Start cooking
        </Button>
        <Button variant="secondary" render={recipeLink}>
          View recipe
        </Button>
      </div>
    </>
  );
}

/**
 * What the grocery list still has to buy for tonight's recipe, and what a send
 * covers. A send is only ever "sent to Kroger", never "received", and one
 * Kroger did not answer says it is not confirmed.
 */
function StillToGet({ names, sent }: TonightGroceries) {
  const openList = (
    <TextLink render={<Link to="/groceries" />} className={INLINE_LINK}>
      Open the list
    </TextLink>
  );
  const unsure = sent.some((g) => g.uncertain);
  const none = unsure
    ? "Kroger has not confirmed what was sent for tonight."
    : sent.length > 0
      ? "Nothing left to buy for tonight."
      : "Nothing left to get for tonight.";
  return (
    <div className="flex flex-col gap-1 rounded-md bg-background px-4 py-3">
      <p className="m-0 text-sm font-semibold text-foreground">
        {names.length > 0 ? "Still to get for tonight" : none}
      </p>
      {names.length > 0 && (
        <p className="m-0 text-sm break-words text-foreground">{holdDots(namesLine(names, 6))}</p>
      )}
      {sent.map((group) => (
        <p key={`${group.day}/${group.uncertain}`} className="m-0 text-sm break-words text-foreground">
          Sent to Kroger {dayName(group.day)}
          {group.uncertain && ", not confirmed"}: {holdDots(namesLine(group.names, 6))}
        </p>
      ))}
      <p className="m-0 text-xs text-muted-foreground">
        {names.length > 0 && "From the grocery list: lines for this recipe not marked Have it. "}
        {openList}
      </p>
    </div>
  );
}
