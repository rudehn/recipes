import { Button, Checkbox, Popover, RadioGroup, cn } from "@rudehn/ui";
import { Tag } from "lucide-react";

import type { Label } from "../../api";
import { EVERYTHING, type LabelFilter } from "./plan";

const ALL = "all";

/**
 * Whose meals the week shows: everything, or one label's. With a label chosen
 * the unlabelled meals stay in view, dimmed, or are hidden too. The button
 * names the label, so a week with meals missing says why; where it is the icon
 * alone, the page says it beside.
 */
export function LabelFilterMenu({
  labels,
  filter,
  onChange,
  compact = false,
}: {
  labels: Label[];
  filter: LabelFilter;
  onChange: (f: LabelFilter) => void;
  /** The icon alone, where there is no room for the word. */
  compact?: boolean;
}) {
  const chosen = labels.find((l) => l.id === filter.label);
  const name = chosen ? `Labels: ${chosen.name}` : "Labels";
  const on = chosen && "[--button-fill:var(--accent)] [--button-edge:var(--primary)]";
  return (
    <Popover
      title="Labels"
      align="end"
      className="max-h-(--available-height) w-64 overflow-y-auto font-sans tracking-normal"
      trigger={
        compact ? (
          <Button variant="outline" size="icon" aria-label={name} className={cn(on)}>
            <Tag aria-hidden="true" />
          </Button>
        ) : (
          <Button variant="outline" className={cn("max-w-60", on)}>
            <Tag aria-hidden="true" />
            <span className="truncate">{name}</span>
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-4">
        <RadioGroup
          label="Show meals for"
          value={filter.label === null ? ALL : String(filter.label)}
          onValueChange={(value) =>
            onChange(
              value === ALL
                ? EVERYTHING
                : { label: Number(value), unlabelled: filter.unlabelled },
            )
          }
          options={[
            { value: ALL, label: "Everything" },
            ...labels.map((l) => ({ value: String(l.id), label: l.name })),
          ]}
        />
        {chosen && (
          <Checkbox
            label="Include unlabelled meals"
            checked={filter.unlabelled}
            onCheckedChange={(unlabelled) => onChange({ ...filter, unlabelled })}
          />
        )}
      </div>
    </Popover>
  );
}
