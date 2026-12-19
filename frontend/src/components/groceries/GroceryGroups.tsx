import { Card, cn } from "@rudehn/ui";
import { useId, useLayoutEffect, useRef } from "react";

import type { CheaperOption, GroceryItem } from "../../api";
import { counts, type Group } from "../../groceries";
import { FULL_BLEED } from "../detail/styles";
import { PhoneLine, WideLine, type LineActions } from "./GroceryLine";
import { BAND, PLAIN_LIST } from "./styles";

interface GroupsProps extends LineActions {
  /** In the order they are walked; one with no heading for a list A to Z. */
  groups: (Omit<Group, "heading"> & { heading: string | null })[];
  cheaper: ReadonlyMap<string, CheaperOption>;
  canPrice: boolean;
  pending: boolean;
  phone: boolean;
}

/**
 * The list itself, in one card: a band for each stretch of the store with its
 * lines under it. On a phone it runs edge to edge.
 */
export function GroceryGroups({ groups, phone, ...line }: GroupsProps) {
  // A line that moves to another group is drawn anew there, which drops the
  // focus if it was on the line. The prices arriving do that to every line.
  const focused = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (focused.current && document.activeElement === document.body) {
      document.getElementById(focused.current)?.focus({ preventScroll: true });
    }
  }, [groups]);

  return (
    <Card
      as="section"
      aria-label="To buy"
      className={cn(
        "min-w-0 overflow-hidden p-0",
        phone && "rounded-none border-x-0 border-t-0 shadow-none",
        phone && FULL_BLEED,
      )}
      onFocus={(e) => {
        // A link or a Fix has no id of its own, so the line's button stands in.
        focused.current =
          e.target.id || e.target.closest("li")?.querySelector("button[aria-pressed]")?.id || null;
      }}
      onBlur={() => {
        focused.current = null;
      }}
    >
      {groups.map(({ heading, items }) => (
        <GroupBand key={heading ?? ""} heading={heading} items={items} phone={phone} {...line} />
      ))}
    </Card>
  );
}

function GroupBand({
  heading,
  items,
  phone,
  cheaper,
  ...line
}: Omit<GroupsProps, "groups"> & { heading: string | null; items: GroceryItem[] }) {
  const headingId = useId();
  const Line = phone ? PhoneLine : WideLine;
  const { toBuy, total } = counts(items);
  return (
    <section aria-labelledby={heading ? headingId : undefined}>
      {heading && (
        <div
          className={cn(
            "flex items-baseline justify-between gap-4 bg-muted py-2 text-sm",
            phone ? BAND : "px-4",
          )}
        >
          <h2
            id={headingId}
            className="m-0 font-sans text-sm font-semibold tracking-normal text-foreground"
          >
            {heading}
          </h2>
          <span className="shrink-0 text-muted-foreground">
            {phone ? `${toBuy} left` : `${total} line${total === 1 ? "" : "s"}`}
          </span>
        </div>
      )}
      <ul className={PLAIN_LIST} aria-label={heading ?? "Every line, A to Z"}>
        {items.map((item) => (
          <Line key={item.key} item={item} cheaper={cheaper.get(item.key)} {...line} />
        ))}
      </ul>
    </section>
  );
}
