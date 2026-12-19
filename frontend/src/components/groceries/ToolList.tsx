import { Button, cn } from "@rudehn/ui";

import { COMFORTABLE } from "../detail/RecipeActions";
import type { Tool } from "./ListHeader";
import { PLAIN_LIST } from "./styles";

/** The list's tools where there is room to show them, under the cards beside the list. */
export function ToolList({ tools }: { tools: Tool[] }) {
  return (
    <ul className={cn(PLAIN_LIST, COMFORTABLE)} aria-label="List tools">
      {tools.map(({ icon: Icon, label, onSelect }) => (
        <li key={label}>
          <Button variant="ghost" className="w-full justify-start px-4" onClick={onSelect}>
            <Icon aria-hidden="true" />
            {label}
          </Button>
        </li>
      ))}
    </ul>
  );
}
