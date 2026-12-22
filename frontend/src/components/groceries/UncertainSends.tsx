import { Alert, Button } from "@rudehn/ui";

import type { UncertainSend } from "../../api";
import { namesLine } from "../../home";
import { dayName } from "../../recipeDetail";
import { toISODate } from "../../dates";
import { DETAIL } from "./styles";

/**
 * Each send Kroger did not answer, asked about until the shopper says. The
 * cart cannot be read back, so the shopper is the only one who can tell
 * whether it arrived; until they do, its lines are held out of "to buy" so a
 * guess cannot order them twice or lose them (ADR 15).
 */
export function UncertainSends({
  sends,
  busy,
  onAnswer,
}: {
  sends: UncertainSend[];
  /** The send being answered, whose buttons wait. */
  busy: string | null;
  onAnswer: (id: string, arrived: boolean) => void;
}) {
  return (
    <>
      {sends.map(({ id, sent_at, names }) => (
        <Alert
          key={id}
          role="status"
          className="mb-4 max-w-none phone:mt-4"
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
          {dayName(toISODate(new Date(sent_at)))}. Check your Kroger cart: did they arrive?
          {names.length > 0 && <span className={DETAIL}> {namesLine(names, 4)}</span>}
        </Alert>
      ))}
    </>
  );
}
