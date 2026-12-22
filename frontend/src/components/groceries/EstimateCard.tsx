import { Button, Card, TextLink, cn } from "@rudehn/ui";
import { ShoppingCart } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Link } from "react-router-dom";

import type { CartStatus, GroceryItem, GroceryPricing, Modality } from "../../api";
import { toISODate } from "../../dates";
import { coverage } from "../../groceries";
import { dayName } from "../../recipeDetail";
import { COMFORTABLE } from "../detail/RecipeActions";
import { money } from "../planner/plan";
import { CollectBy } from "./CollectBy";
import { DETAIL } from "./styles";

const LINE = "m-0 text-sm text-pretty text-muted-foreground";

/**
 * About what the shop costs, how much of it that covers, and the way to the
 * Kroger cart. The button opens the review and never sends: the cart can be
 * written and not read, so what is going has to be seen first (ADR 4).
 *
 * The cart's part is absent where the server is not set up for it, rather than
 * there and disabled: a control that can never work is not information.
 */
export function EstimateCard({
  pricing,
  pending,
  lines,
  cart,
  sentAt,
  modality,
  onModality,
  onReview,
  reviewBar = false,
}: {
  pricing: GroceryPricing | null;
  /** The prices are on their way. */
  pending: boolean;
  lines: GroceryItem[];
  /** Null until it is known, and when it could not be. */
  cart: CartStatus | null;
  /** When the latest send that covers this list's lines went. */
  sentAt: string | null;
  modality: Modality;
  onModality: (modality: Modality) => void;
  onReview: () => void;
  /** The fixed review bar is on screen, so the card does not say the same button again. */
  reviewBar?: boolean;
}) {
  const headingId = useId();
  // Nothing priced, or nothing left to pay for, is not a total of nothing.
  const priced = pricing && pricing.priced > 0 ? pricing : null;
  const orders = lines.length > 0 && cart?.configured ? cart : null;
  if (!priced && !pending && !orders) return null;

  let send: ReactNode = null;
  if (orders && !orders.connected) {
    send = (
      <p className={LINE}>
        Order this list from Kroger.{" "}
        <TextLink render={<Link to="/settings" />}>Connect your account</TextLink>
      </p>
    );
  } else if (orders) {
    send = (
      <>
        <CollectBy value={modality} onChange={onModality} />
        {!reviewBar && (
          <Button variant="primary" className="w-full" onClick={onReview}>
            <ShoppingCart aria-hidden="true" />
            Review and send to cart
          </Button>
        )}
        <p className={DETAIL}>
          {sentAt && <>Last sent {dayName(toISODate(new Date(sentAt)))}. </>}
          Kroger&rsquo;s cart can&rsquo;t be read back, so the review shows everything that will be
          added.
        </p>
      </>
    );
  }

  return (
    <Card
      as="section"
      aria-labelledby={headingId}
      aria-busy={pending}
      className={cn("flex flex-col gap-4 p-6 phone:p-4", COMFORTABLE)}
    >
      <div>
        <h2
          id={headingId}
          className={cn(
            "m-0 font-sans tracking-normal",
            priced || pending
              ? "text-xs font-medium text-muted-foreground"
              : "text-base font-semibold text-foreground",
          )}
        >
          {priced || pending ? "Estimate" : "Kroger cart"}
        </h2>
        {pending && !priced && <p className={cn(LINE, "min-h-24")}>Looking up prices…</p>}
        {priced && (
          <>
            <p className="m-0 text-3xl font-semibold text-foreground">{money(priced.total)}</p>
            {priced.saved > 0 && (
              <p className="m-0 text-sm text-success-text">{money(priced.saved)} off with offers</p>
            )}
            <p className={LINE}>
              {coverage(priced, lines)} ·{" "}
              <TextLink render={<Link to="/settings" />}>Change store</TextLink>
            </p>
          </>
        )}
      </div>
      {send}
    </Card>
  );
}
