import { Button, Card, cn } from "@rudehn/ui";
import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";

import type { GroceryPricing } from "../../api";
import { toISODate } from "../../dates";
import { dayName } from "../../recipeDetail";
import { COMFORTABLE } from "../detail/RecipeActions";
import { money } from "../planner/plan";
import { LINE, TITLE } from "./styles";

/**
 * The room a line will take while its answer is on its way: one line where
 * the card has the page's width, two on a phone.
 */
const PENDING_LINE = <div aria-hidden="true" className="h-5 phone:h-10" />;

/**
 * The week's shop in a glance: how much there is to buy, about what it costs,
 * and when a list last went to the cart. It only opens the list; sending it
 * is the Groceries page's, where what is sent can be read first (ADR 4).
 */
export function GroceriesCard({
  range,
  toBuy,
  pricing,
  lastSentAt,
  failure,
}: {
  /** The week, as "Dec 14 - 20". */
  range: string;
  /** How many lines are to buy, or null until the list is loaded. */
  toBuy: number | null;
  /** Null when there is no price to give, undefined while it is being asked for. */
  pricing: GroceryPricing | null | undefined;
  /** When a list was last sent, null for never, undefined while it is being asked for. */
  lastSentAt: string | null | undefined;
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
          ) : (
            <p className="m-0 text-base text-foreground">Nothing to buy for {range}</p>
          )}
          {toBuy > 0 && pricing === undefined && PENDING_LINE}
          {toBuy > 0 && pricing && <Estimate {...pricing} />}
          {lastSentAt === undefined
            ? PENDING_LINE
            : lastSentAt && (
                <p className={LINE}>
                  Sent to your Kroger cart {dayName(toISODate(new Date(lastSentAt)))}. Anything
                  added since is not in the cart.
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
