import { Button, Card, TextLink, cn } from "@rudehn/ui";
import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";

import type { GroceryPricing } from "../../api";
import type { SentSummary } from "../../home";
import { toISODate } from "../../dates";
import { dayName } from "../../recipeDetail";
import { COMFORTABLE } from "../detail/RecipeActions";
import { money } from "../planner/plan";
import { INLINE_LINK, LINE, TITLE } from "./styles";

/**
 * The room a line will take while its answer is on its way: one line where
 * the card has the page's width, two on a phone.
 */
const PENDING_LINE = <div aria-hidden="true" className="h-5 phone:h-10" />;

/**
 * The week's shop in a glance: how much there is to buy, about what it costs,
 * what is already sent, and next week's. It only opens the list; sending it
 * is the Groceries page's, where what is sent can be read first (ADR 4).
 */
export function GroceriesCard({
  range,
  toBuy,
  pricing,
  sent,
  next,
  failure,
}: {
  /** The week, as "Dec 14 - 20". */
  range: string;
  /** How many lines are to buy, or null until the list is loaded. */
  toBuy: number | null;
  /** Null when there is no price to give, undefined while it is being asked for. */
  pricing: GroceryPricing | null | undefined;
  /** What the list says is sent, null when nothing is. */
  sent: SentSummary | null;
  /**
   * Next week's list, when it has meals: null for none, or when it could not be
   * loaded, undefined while it is being asked for.
   */
  next: { toBuy: number; start: string; end: string } | null | undefined;
  /** In place of the list, when it could not be loaded. */
  failure: ReactNode;
}) {
  const headingId = useId();
  return (
    <Card
      as="section"
      aria-labelledby={headingId}
      aria-busy={!failure && toBuy === null}
      className="flex min-w-0 flex-col gap-3 p-6 phone:p-4"
    >
      <h2 id={headingId} className={TITLE}>
        Groceries
      </h2>
      {failure}
      {!failure && toBuy === null && (
        <p className={cn(LINE, "min-h-25 phone:min-h-35")}>Loading…</p>
      )}
      {!failure && toBuy !== null && (
        <>
          {toBuy > 0 ? (
            <p className="m-0 text-base text-muted-foreground">
              <span className="mr-1 text-3xl font-semibold text-foreground">{toBuy}</span> to buy
              for {range}
            </p>
          ) : sent ? (
            <p className="m-0 text-base text-foreground">
              {sent.uncertain
                ? "Everything was sent to Kroger, but it has not confirmed"
                : "Everything has been sent to Kroger"}
            </p>
          ) : (
            <p className="m-0 text-base text-foreground">Nothing to buy for {range}</p>
          )}
          {toBuy > 0 && pricing === undefined && PENDING_LINE}
          {toBuy > 0 && pricing && <Estimate {...pricing} />}
          {toBuy > 0 && sent?.uncertain && (
            <p className={LINE}>
              Kroger did not confirm a send on {dayName(toISODate(new Date(sent.at)))}.
            </p>
          )}
          {next === undefined
            ? PENDING_LINE
            : next && (
                <p className={LINE}>
                  <TextLink
                    render={<Link to={`/groceries?start=${next.start}&end=${next.end}`} />}
                    className={INLINE_LINK}
                  >
                    Next week: {next.toBuy > 0 ? `${next.toBuy} to buy` : "nothing left to buy"}
                  </TextLink>
                </p>
              )}
        </>
      )}
      {!failure && (
        <div className={cn("mt-auto", COMFORTABLE)}>
          <Button variant="secondary" render={<Link to="/groceries" />}>
            Open the list
          </Button>
        </div>
      )}
    </Card>
  );
}

/**
 * About what the list costs, with how much of it that covers when it is not
 * all. Nothing when none of it is priced: "$0.00" would read as free.
 */
function Estimate({ store, total, saved, priced, total_lines }: GroceryPricing) {
  if (priced === 0) return null;
  return (
    <p className={LINE}>
      About {money(total)} at {store.name}
      {saved > 0 && (
        <>
          ,{" "}
          <span className="whitespace-nowrap text-success-text">
            {money(saved)} off with offers
          </span>
        </>
      )}
      {priced < total_lines && (
        <>
          ,{" "}
          <span className="whitespace-nowrap">
            {priced} of {total_lines} priced
          </span>
        </>
      )}
    </p>
  );
}
