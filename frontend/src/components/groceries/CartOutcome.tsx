import { Alert, Button, Card, TextLink, cn } from "@rudehn/ui";
import { ExternalLink } from "lucide-react";
import { forwardRef, useId } from "react";

import type { CartResult, LeftOut } from "../../api";
import { CART_PROBLEM_LABELS } from "../../issues";
import { PLAIN_LIST, RULED } from "./styles";

const KROGER_CART_URL = "https://www.kroger.com/cart";

const krogerSearchUrl = (name: string) =>
  `https://www.kroger.com/search?query=${encodeURIComponent(name)}`;

/**
 * What a send did, and what is left to buy by hand. It stays until Done: it is
 * a list being worked through on kroger.com, not news.
 *
 * One live region says both as one message: the Alert inside gives up its own
 * role, since a region inside another is read twice by some screen readers and
 * not at all by others. Assertive when nothing went, like the Alert it stands
 * in for. Focus comes here when the review closes, whose button is gone.
 */
export const CartOutcome = forwardRef<
  HTMLDivElement,
  { result: CartResult; onDone: () => void }
>(function CartOutcome({ result, onDone }, ref) {
  const done = (
    <Button variant="outline" size="sm" onClick={onDone}>
      Done
    </Button>
  );
  const { outcome, sent } = result;
  // Nothing went and nothing was already covered either: a send that did nothing.
  const failed = outcome === "nothing" && sent.length === 0;
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={failed || outcome === "uncertain" ? "alert" : "status"}
      className="mb-5 flex flex-col gap-3 outline-none phone:mt-4 phone:mb-4"
    >
      {outcome === "uncertain" ? (
        // Kroger did not answer, so the items may or may not be in the cart.
        // They are held out of "to buy" until the shopper says which.
        <Alert role={undefined} className="max-w-none" action={done}>
          Kroger did not answer, so these items may or may not be in your cart.{" "}
          <a href={KROGER_CART_URL} target="_blank" rel="noreferrer">
            Open your cart
          </a>{" "}
          {result.send_id === null
            ? // A pasted list is stored nowhere, so there is nothing to ask about later.
              "to see before sending it again."
            : "to see, then say whether they arrived. They are held out of your list until you do."}
        </Alert>
      ) : outcome === "nothing" ? (
        // The server plans again as it sends, so a line that has gone since the
        // review can leave this at nothing. "0 items added" would read as a
        // success and leave the shopper waiting for an empty order.
        <Alert
          variant={failed ? "destructive" : "default"}
          role={undefined}
          className="max-w-none"
          action={done}
        >
          {failed ? "Nothing was added to your Kroger cart." : "Nothing new was added to your Kroger cart."}
        </Alert>
      ) : (
        <Alert role={undefined} className="max-w-none" action={done}>
          {result.added} item{result.added === 1 ? "" : "s"} added to your Kroger cart.
          {/* The app cannot read the cart back, so it does not claim to know
              what is in there: it points at the place that does. */}{" "}
          <a href={KROGER_CART_URL} target="_blank" rel="noreferrer">
            Open your cart
          </a>{" "}
          to check it over and pick a time.
        </Alert>
      )}
      {sent.length > 0 && (
        <p className="m-0 text-sm text-pretty text-muted-foreground">
          Already sent, so not added again: {sent.map((line) => line.name).join(", ")}.
        </p>
      )}
      {result.left_out.length > 0 && <StillToAdd lines={result.left_out} />}
    </div>
  );
});

/**
 * What a send left behind, as the list to finish the order from by hand: each
 * with the amount the meals asked for and a search that finds it at Kroger.
 */
function StillToAdd({ lines }: { lines: LeftOut[] }) {
  const headingId = useId();
  return (
    <Card as="section" aria-labelledby={headingId} className="p-4">
      <h2
        id={headingId}
        className="m-0 mb-1 font-sans text-base font-semibold tracking-normal text-foreground"
      >
        {lines.length} still to add yourself
      </h2>
      <ul className={PLAIN_LIST}>
        {lines.map((line) => (
          <li
            key={line.key}
            className={cn(RULED, "flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm")}
          >
            <span className="font-medium text-foreground wrap-anywhere">{line.name}</span>
            {line.amounts.length > 0 && (
              <span className="text-muted-foreground">{line.amounts.join(" + ")}</span>
            )}
            <span className="text-xs text-warning-text">{CART_PROBLEM_LABELS[line.problem]}</span>
            <TextLink
              href={krogerSearchUrl(line.name)}
              target="_blank"
              rel="noreferrer"
              className="relative ml-auto inline-flex items-center gap-1 after:absolute after:-inset-3 after:content-['']"
            >
              Search Kroger <span className="sr-only">for {line.name}</span>
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </TextLink>
          </li>
        ))}
      </ul>
    </Card>
  );
}
