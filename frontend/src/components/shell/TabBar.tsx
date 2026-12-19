import { Menu, MenuLinkItem, cn } from "@rudehn/ui";
import { EllipsisVertical, type LucideIcon } from "lucide-react";
import { NavLink, matchPath, useLocation } from "react-router-dom";

import { MORE, TABS } from "./sections";

/**
 * One tab: a fifth of the bar, whatever its label. Its height is the token the
 * page leaves room for below itself, so the two cannot be changed apart.
 */
const TAB = cn(
  "group flex min-h-(--legacy-tabbar) min-w-0 flex-1 flex-col items-center justify-center gap-0.5",
  "text-xs font-medium text-muted-foreground no-underline transition-colors",
  "aria-[current=page]:text-accent-foreground",
  // The ring's colour is set at rest, or it would fade in from the text's.
  // Drawn inside the tab: outside it, the screen's edge would cut it off.
  "outline-ring focus-visible:outline-2 focus-visible:-outline-offset-2",
);

/** A tab's icon over its label, the icon in a pill that fills on the current one. */
function TabFace({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <>
      <span
        className={cn(
          "flex h-7 w-14 items-center justify-center rounded-full transition-colors",
          "group-aria-[current=page]:bg-accent",
        )}
      >
        <Icon aria-hidden="true" className="size-5" />
      </span>
      {label}
    </>
  );
}

/**
 * The sections along the bottom of a phone, under the thumb. Four have a tab;
 * the rest open from More, which is current while one of them is.
 */
export function TabBar() {
  const { pathname } = useLocation();
  const inMore = MORE.some(({ to }) => matchPath({ path: to, end: false }, pathname));

  return (
    <nav
      aria-label="Sections"
      // What floats near the bottom of the window (a note) measures the bar by this.
      data-slot="tab-bar"
      className={cn(
        "fixed inset-x-0 bottom-0 z-(--legacy-z-topbar) flex border-0 border-t border-solid",
        "border-border bg-card pb-[env(safe-area-inset-bottom)] font-sans tracking-normal",
      )}
    >
      {TABS.map(({ to, label, icon }) => (
        <NavLink
          key={to}
          to={to}
          // Every address starts with Home's, so Home is current only at exactly its own.
          end={to === "/"}
          className={() => TAB}
        >
          <TabFace icon={icon} label={label} />
        </NavLink>
      ))}
      <Menu
        side="top"
        align="end"
        // Drawn outside the bar, so it takes the app's face for itself.
        className="font-sans tracking-normal"
        trigger={
          <button type="button" aria-current={inMore ? "page" : undefined} className={TAB}>
            <TabFace icon={EllipsisVertical} label="More" />
          </button>
        }
      >
        {MORE.map(({ to, label, icon }) => (
          <MenuLinkItem
            key={to}
            icon={icon}
            render={<NavLink to={to} />}
            className={cn(
              "min-h-(--control-height-comfortable)",
              "aria-[current=page]:font-semibold aria-[current=page]:text-primary-text",
            )}
          >
            {label}
          </MenuLinkItem>
        ))}
      </Menu>
    </nav>
  );
}
