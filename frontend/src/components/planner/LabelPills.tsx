import type { Label } from "../../api";
import { PLAIN_LIST } from "./styles";

/** A meal's labels, after its title. An unlabelled meal gets nothing at all. */
export function LabelPills({ labels }: { labels: Label[] }) {
  if (labels.length === 0) return null;
  return (
    <ul className={`${PLAIN_LIST} flex flex-wrap gap-1`} aria-label="Labels">
      {labels.map((l) => (
        <li
          key={l.id}
          // Outlined: a filled one has the same ground as today's row.
          className="max-w-full truncate rounded-full border border-solid border-border bg-card px-2 text-xs text-foreground"
          title={l.name}
        >
          {l.name}
        </li>
      ))}
    </ul>
  );
}
