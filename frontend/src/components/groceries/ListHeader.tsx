import { Button, Menu, MenuItem, TextLink, ToggleGroup, cn } from "@rudehn/ui";
import { Ellipsis, type LucideIcon } from "lucide-react";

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

interface HeaderProps {
  start: string;
  end: string;
  /** Null until the list is loaded. */
  counts: { toBuy: number; have: number; total: number } | null;
  /** The list's tools in a menu, where there is no column beside the list for them. */
  tools: Tool[] | null;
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
            ? `${counts.toBuy} to buy${counts.have > 0 ? `, ${counts.have} marked Have it` : ""} · for`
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
 * tools behind one button. Progress is of Have it marks, the only thing known:
 * the Kroger cart cannot be read back (ADR 4).
 */
export function PhoneHeader({
  start,
  end,
  counts,
  tools,
  otherWeek,
  sent,
}: HeaderProps & {
  /** Whether the days are not this week's, which is then said. */
  otherWeek: boolean;
  /** The day the list went to the cart, as "Sun Dec 13"; null for not lately. */
  sent: string | null;
}) {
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
      {otherWeek && (
        <p className="m-0 text-sm text-muted-foreground">For meals {rangeLabel(start, end)}</p>
      )}
      {counts && counts.total > 0 && (
        <>
          <p className="m-0 text-sm text-muted-foreground">
            <strong className="font-semibold text-foreground">{counts.toBuy} left to buy</strong> ·{" "}
            {counts.have} of {counts.total} lines marked Have it
          </p>
          <div
            role="progressbar"
            aria-label="Marked Have it"
            aria-valuemin={0}
            aria-valuemax={counts.total}
            aria-valuenow={counts.have}
            aria-valuetext={`${counts.have} of ${counts.total}`}
            className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full bg-primary transition-[width] motion-reduce:transition-none"
              style={{ width: `${(counts.have / counts.total) * 100}%` }}
            />
          </div>
        </>
      )}
      {sent && counts && counts.toBuy > 0 && (
        <p className="m-0 mt-2.5 rounded-md bg-accent px-3 py-2 text-xs text-accent-foreground">
          Sent to your Kroger cart {sent}. Shopping in store instead? Mark each line Have it as it
          goes in your basket.
        </p>
      )}
    </header>
  );
}
