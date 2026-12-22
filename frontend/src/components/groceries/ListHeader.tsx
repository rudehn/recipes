import { Button, Menu, MenuItem, TextLink, ToggleGroup, cn } from "@rudehn/ui";
import { Ellipsis, type LucideIcon } from "lucide-react";

import type { WeekCounts } from "../../useGroceryList";
import { rangeLabel } from "../../home";
import { COMFORTABLE } from "../detail/RecipeActions";
import { FULL_BLEED } from "../detail/styles";
import { BAND } from "./styles";

/** Something to do to the list now and then. */
export interface Tool {
  icon: LucideIcon;
  label: string;
  onSelect: () => void;
}

export type Order = "aisle" | "name";

const TITLE = "m-0 font-sans font-semibold tracking-normal text-foreground";

/** Which of the two weeks the list is, or neither when its days were picked by hand. */
export type Week = "this" | "next" | "";

interface HeaderProps {
  start: string;
  end: string;
  /** Null until the list is loaded. */
  counts: { toBuy: number; have: number; sent: number; total: number } | null;
  /** The list's tools in a menu, where there is no column beside the list for them. */
  tools: Tool[] | null;
  week: Week;
  /** What each week has to buy; a week not known leaves its count out. */
  weekCounts: WeekCounts | null;
  onWeek: (week: "this" | "next") => void;
}

/** "This week / Next week", each with its to-buy count. Neither is pressed on other days. */
function WeekSwitch({
  week,
  weekCounts,
  onWeek,
  className,
}: Pick<HeaderProps, "week" | "weekCounts" | "onWeek"> & { className?: string }) {
  const label = (name: string, count: number | null | undefined) =>
    count == null ? name : `${name} (${count})`;
  return (
    <ToggleGroup
      label="Week"
      className={className}
      value={week}
      onValueChange={(next) => {
        if (next !== "") onWeek(next);
      }}
      options={[
        { value: "this", label: label("This week", weekCounts?.thisWeek) },
        { value: "next", label: label("Next week", weekCounts?.nextWeek) },
      ]}
    />
  );
}

function ToolsMenu({ tools }: { tools: Tool[] }) {
  return (
    <Menu
      align="end"
      className="font-sans tracking-normal"
      trigger={
        <Button variant="ghost" size="icon" aria-label="List tools">
          <Ellipsis aria-hidden="true" />
        </Button>
      }
    >
      {tools.map(({ icon, label, onSelect }) => (
        <MenuItem
          key={label}
          icon={icon}
          className="min-h-(--control-height-comfortable)"
          onClick={onSelect}
        >
          {label}
        </MenuItem>
      ))}
    </Menu>
  );
}

/** The page's title over what the list comes to, the days it is for, and its order. */
export function WideHeader({
  start,
  end,
  counts,
  tools,
  week,
  weekCounts,
  onWeek,
  order,
  onOrder,
  onChangeDates,
}: HeaderProps & {
  /** Null when no line has an aisle: a choice that changes nothing is a puzzle. */
  order: Order | null;
  onOrder: (order: Order) => void;
  onChangeDates: () => void;
}) {
  return (
    <header className={cn("mb-5 flex items-end justify-between gap-4", COMFORTABLE)}>
      <div className="min-w-0">
        <h1 className={cn(TITLE, "text-3xl")}>Groceries</h1>
        <p className="m-0 text-base text-muted-foreground">
          {counts && counts.total > 0
            ? `${counts.toBuy} to buy${counts.have > 0 ? `, ${counts.have} marked Have it` : ""}${counts.sent > 0 ? `, ${counts.sent} sent to Kroger` : ""} · for`
            : "For"}{" "}
          meals {rangeLabel(start, end)} ·{" "}
          <TextLink
            render={<button type="button" />}
            className="relative after:absolute after:-inset-2.5 after:content-['']"
            onClick={onChangeDates}
          >
            Change dates
          </TextLink>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <WeekSwitch week={week} weekCounts={weekCounts} onWeek={onWeek} />
        {order && (
          <ToggleGroup
            label="Sort the list"
            value={order}
            onValueChange={onOrder}
            options={[
              { value: "aisle", label: "By aisle" },
              { value: "name", label: "A to Z" },
            ]}
          />
        )}
        {tools && <ToolsMenu tools={tools} />}
      </div>
    </header>
  );
}

/**
 * The header for the aisle: how much is left, how far along that is, and the
 * tools behind one button. Progress is of lines that are done with: marked
 * Have it, or covered by a send. A send is a fact about this app's request
 * and not about the cart, which cannot be read (ADR 4).
 */
export function PhoneHeader({
  start,
  end,
  counts,
  tools,
  week,
  weekCounts,
  onWeek,
}: HeaderProps) {
  const done = counts ? counts.have + counts.sent : 0;
  return (
    <header
      className={cn(
        "-mt-6 border-0 border-b border-solid border-border bg-card pt-4 pb-3",
        FULL_BLEED,
        BAND,
      )}
    >
      <div className={cn("flex items-center justify-between", COMFORTABLE)}>
        <h1 className={cn(TITLE, "text-2xl")}>Groceries</h1>
        {tools && <ToolsMenu tools={tools} />}
      </div>
      <WeekSwitch
        week={week}
        weekCounts={weekCounts}
        onWeek={onWeek}
        className="mb-2 w-full"
      />
      {week !== "this" && (
        <p className="m-0 text-sm text-muted-foreground">For meals {rangeLabel(start, end)}</p>
      )}
      {counts && counts.total > 0 && (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            <strong className="font-semibold text-foreground">{counts.toBuy} left to buy</strong> ·{" "}
            {done} of {counts.total} lines done
          </p>
          <div
            role="progressbar"
            aria-label="Lines done"
            aria-valuemin={0}
            aria-valuemax={counts.total}
            aria-valuenow={done}
            aria-valuetext={`${done} of ${counts.total}`}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full bg-primary transition-[width] motion-reduce:transition-none"
              style={{ width: `${(done / counts.total) * 100}%` }}
            />
          </div>
        </>
      )}
    </header>
  );
}
