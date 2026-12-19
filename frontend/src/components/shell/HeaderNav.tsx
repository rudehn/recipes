import { cn } from "@rudehn/ui";
import { NavLink } from "react-router-dom";

import { SECTIONS, SETTINGS } from "./sections";

/** What the header's links share: quiet until hovered, filled where you are. */
const LINK = cn(
  "flex items-center rounded-md text-muted-foreground no-underline transition-colors",
  "hover:bg-secondary hover:text-foreground",
  "aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground",
  // The ring's colour is set at rest, or it would fade in from the text's.
  "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
);

/** A wide window's way around: the sections after the brand, and Settings at the far edge. */
export function HeaderNav() {
  const { to, label, icon: Icon } = SETTINGS;
  return (
    <>
      <nav aria-label="Sections" className="flex min-w-0 flex-1 flex-wrap gap-1">
        {SECTIONS.map((section) => (
          <NavLink
            key={section.to}
            to={section.to}
            // Every address starts with Home's, so Home is current only at exactly its own.
            end={section.to === "/"}
            className={cn(
              LINK,
              "min-h-(--control-height-comfortable) px-3 text-sm font-medium pointer-coarse:text-base",
            )}
          >
            {section.label}
          </NavLink>
        ))}
      </nav>
      <NavLink
        to={to}
        aria-label={label}
        title={label}
        className={cn(LINK, "size-(--control-height-comfortable) shrink-0 justify-center")}
      >
        <Icon aria-hidden="true" className="size-5" />
      </NavLink>
    </>
  );
}
