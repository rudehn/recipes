import { Button } from "@rudehn/ui";
import { CalendarCheck, CalendarPlus } from "lucide-react";
import { useRef, useState } from "react";

import { api, type PlanPick, type RecipeSummary } from "../api";

/**
 * Puts a recipe in this week's picks, or takes it out again.
 *
 * Pressed means the owner picked it. A suggested pick is not pressed, so
 * pressing it takes it over: it becomes the owner's pick, and the week's
 * suggestions no longer replace it. The answer goes to `onChange` (the new
 * pick, or null once removed) and the outcome in words to `onStatus`, for the
 * page's status line, saying whether it failed.
 */
export function AddToWeekButton({
  recipe,
  weekStart,
  pick,
  onChange,
  onStatus,
}: {
  recipe: RecipeSummary;
  /**
   * The Monday of the week the page shows, as an ISO date. The page's, not
   * the clock's: past midnight on a Sunday the clock is in the next week, and
   * the pick would land in a week the cards are not marking.
   */
  weekStart: string;
  pick: PlanPick | undefined;
  onChange: (pick: PlanPick | null) => void;
  onStatus: (message: string, failed: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  // State alone is a render behind a second tap, so the guard is a ref.
  const inFlight = useRef(false);
  const picked = pick !== undefined && !pick.suggested;

  async function press() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      if (picked) {
        await api.removePick(pick.id);
        onChange(null);
        onStatus(`Took ${recipe.title} off this week.`, false);
      } else {
        onChange(await api.addPick(weekStart, recipe.id));
        onStatus(`Added ${recipe.title} to this week.`, false);
      }
    } catch {
      // The button stays as it was, so it is still there for another try.
      onStatus(`Couldn't change ${recipe.title} this week. Try again.`, true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const Icon = picked ? CalendarCheck : CalendarPlus;
  return (
    <Button
      variant="outline"
      size="icon"
      aria-label={`Add ${recipe.title} to this week`}
      aria-pressed={picked}
      // Not `disabled`, which would drop the focus the press started from.
      aria-disabled={busy || undefined}
      onClick={press}
      // Picked reads from across the grid by its ink and edge, not only the icon.
      className="size-11 rounded-full bg-card shadow-sm aria-pressed:border-primary aria-pressed:text-primary-text"
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}
