import { Button, ToggleGroup, cn } from "@rudehn/ui";
import { ChevronLeft, ChevronRight, List } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import type { PlanCost } from "../../api";
import { rangeLabel } from "../../home";
import { COMFORTABLE } from "../detail/RecipeActions";
import { FULL_BLEED } from "../detail/styles";
import { BAND } from "../groceries/styles";
import { money } from "./plan";
import type { View } from "./week";

const TITLE = "m-0 font-sans font-semibold tracking-normal text-foreground";

interface HeaderProps {
  /** The week's first and last days, ISO. */
  start: string;
  end: string;
  /** The first day of the list the link opens: today in this week, else the Monday. */
  listStart: string;
  /** Whether the week shown is today's. */
  thisWeek: boolean;
  /** Null without pricing, or until it is known. */
  cost: PlanCost | null;
  /** Steps a week back (-1) or on (1). */
  onStep: (weeks: number) => void;
  onToday: () => void;
}

/**
 * What the week costs, as two numbers on purpose (ADR 6). Cooking prices the
 * share of each package the meals use; shopping prices whole packages. The
 * gap is what is left in the cupboard after the week, and is worth seeing
 * rather than hiding. What the first covers is beside it, always.
 */
function Totals({ cost, short }: { cost: PlanCost; short: boolean }) {
  const strong = "font-semibold text-foreground";
  const shop = cost.grocery_total !== null && (
    <>
      <strong className={strong}>{money(cost.grocery_total)}</strong> left to shop
      {!short && ", in whole packages"}
    </>
  );
  return (
    <p
      className={cn(
        "m-0 text-muted-foreground tabular-nums",
        short ? "mt-1 text-xs" : "text-right text-sm",
      )}
    >
      est. <strong className={strong}>{money(cost.total)}</strong> to cook, {cost.priced} of{" "}
      {cost.total_lines} line{cost.total_lines === 1 ? "" : "s"} priced
      {shop && (short ? <>{"\u00a0· "}{shop}</> : <><br />{shop}</>)}
    </p>
  );
}

function GroceryLink({ start, end, icon = true }: { start: string; end: string; icon?: boolean }) {
  return (
    <Button
      variant="secondary"
      render={<Link to={`/groceries?start=${start}&end=${end}`} />}
    >
      {icon && <List aria-hidden="true" />}
      Grocery list
    </Button>
  );
}

function Step({ weeks, onStep, variant }: {
  weeks: 1 | -1;
  onStep: (weeks: number) => void;
  variant: "outline" | "ghost";
}) {
  const Icon = weeks < 0 ? ChevronLeft : ChevronRight;
  const name = weeks < 0 ? "Previous week" : "Next week";
  return (
    <Button
      variant={variant}
      size="icon"
      aria-label={name}
      title={name}
      onClick={() => onStep(weeks)}
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}

/** Nothing priced is no estimate at all, rather than one of $0.00. */
const shownCost = (cost: PlanCost | null) => (cost && cost.priced > 0 ? cost : null);

export function WideHeader({ start, end, listStart, cost, onStep, onToday }: HeaderProps) {
  const totals = shownCost(cost);
  return (
    <header className={cn("mb-5 flex flex-wrap items-center gap-3", COMFORTABLE)}>
      <h1 className={cn(TITLE, "mr-2 text-3xl")}>Plan</h1>
      <Button variant="outline" onClick={onToday}>
        Today
      </Button>
      <Step weeks={-1} onStep={onStep} variant="outline" />
      <Step weeks={1} onStep={onStep} variant="outline" />
      <p className="m-0 ml-1 text-xl font-semibold whitespace-nowrap" aria-live="polite">
        {rangeLabel(start, end)}
      </p>
      <div className="ml-auto flex items-center gap-4">
        {totals && <Totals cost={totals} short={false} />}
        <GroceryLink start={listStart} end={end} />
      </div>
    </header>
  );
}

/** The phone's header: a band across the top, with the view's own controls in it. */
export function PhoneHeader({
  start,
  end,
  listStart,
  thisWeek,
  cost,
  onStep,
  onToday,
  view,
  labels,
  filteredBy,
  note,
}: HeaderProps & {
  view: ReactNode;
  /** The labels' menu, once there are labels. */
  labels: ReactNode;
  /** The label chosen in it, which its icon alone does not say. */
  filteredBy: string | undefined;
  /** What the view leaves out, when that is anything. */
  note: string | null;
}) {
  const totals = shownCost(cost);
  return (
    <header
      className={cn(
        "-mt-6 border-0 border-b border-solid border-border bg-card pt-3 pb-3",
        FULL_BLEED,
        BAND,
        COMFORTABLE,
      )}
    >
      <div className="-mr-2 flex items-center">
        <h1 className={cn(TITLE, "flex-1 text-2xl")}>Plan</h1>
        {/* This week needs no way back to itself. */}
        {!thisWeek && (
          <Button
            variant="ghost"
            className="px-2 [--button-ink:var(--primary-text)]"
            onClick={onToday}
          >
            Today
          </Button>
        )}
        <Step weeks={-1} onStep={onStep} variant="ghost" />
        <p className="m-0 text-base font-semibold whitespace-nowrap" aria-live="polite">
          {rangeLabel(start, end)}
        </p>
        <Step weeks={1} onStep={onStep} variant="ghost" />
      </div>
      {totals && <Totals cost={totals} short />}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {view}
        <div className="ml-auto flex items-center gap-2">
          {labels}
          {/* With the labels' button beside it there is no room for both icons. */}
          <GroceryLink start={listStart} end={end} icon={!labels} />
        </div>
      </div>
      {filteredBy && (
        <p className="m-0 mt-2 text-sm font-medium break-words">Labels: {filteredBy}</p>
      )}
      {note && <p className="m-0 mt-2 text-xs text-muted-foreground">{note}</p>}
    </header>
  );
}

/** Dinners alone, or all four meals. */
export function ViewToggle({ view, onView }: { view: View; onView: (view: View) => void }) {
  return (
    <ToggleGroup
      label="Meals shown"
      value={view}
      onValueChange={onView}
      options={[
        { value: "dinner", label: "Dinner" },
        { value: "all", label: "All meals" },
      ]}
    />
  );
}
