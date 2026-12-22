import { Alert, Button } from "@rudehn/ui";
import { useEffect, useRef, type ReactNode } from "react";

import type { UncertainSend } from "../../api";
import { namesLine } from "../../home";
import { dayName } from "../../recipeDetail";
import { toISODate } from "../../dates";
import { DETAIL } from "./styles";

const KROGER_CART_URL = "https://www.kroger.com/cart";

/**
 * Each send Kroger did not answer, asked about until the shopper says. The
 * cart cannot be read back, so the shopper is the only one who can tell
 * whether it arrived; until they do, its lines are held out of "to buy" so a
 * guess cannot order them twice or lose them (ADR 15).
 */
export function UncertainSends({
  sends,
  busy,
  fresh,
  onAnswer,
}: {
  sends: UncertainSend[];
  /** The send being answered, whose buttons wait. */
  busy: string | null;
  /**
   * The send this page just made, which Kroger did not answer. Its question is
   * the whole outcome of pressing Send, so it is announced at once and takes
   * the focus the review's button left behind.
   */
  fresh: string | null;
  onAnswer: (id: string, arrived: boolean) => void;
}) {
  return (
    <>
      {sends.map(({ id, sent_at, names }) => (
        <Question key={id} fresh={id === fresh}>
          <Alert
            role={undefined}
            className="max-w-none"
            action={
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy === id}
                  onClick={() => onAnswer(id, true)}
                >
                  They arrived
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy === id}
                  onClick={() => onAnswer(id, false)}
                >
                  They did not
                </Button>
              </div>
            }
          >
            Kroger did not answer when {names.length} item{names.length === 1 ? " was" : "s were"} sent{" "}
            {dayName(toISODate(new Date(sent_at)))}. Check your Kroger cart: did they arrive?{" "}
            <a href={KROGER_CART_URL} target="_blank" rel="noreferrer">
              Open your cart
            </a>
            {names.length > 0 && <span className={DETAIL}> {namesLine(names, 4)}</span>}
          </Alert>
        </Question>
      ))}
    </>
  );
}

/**
 * One question's live region, the page's one say of it. Fresh from a send it
 * is an alert and holds the focus; otherwise it is a quiet status, as it was
 * found on opening the page.
 */
function Question({ fresh, children }: { fresh: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (fresh) ref.current?.focus();
  }, [fresh]);
  return (
    <div
      ref={ref}
      tabIndex={-1}
      role={fresh ? "alert" : "status"}
      className="mb-4 outline-none phone:mt-4"
    >
      {children}
    </div>
  );
}
