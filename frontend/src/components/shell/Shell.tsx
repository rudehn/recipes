import { cn } from "@rudehn/ui";
import { Link, Outlet, useMatch } from "react-router-dom";

import pot from "../../assets/pot.svg";
import { PHONE, below } from "../../layout";
import { useMediaQuery } from "../../useMediaQuery";
import { InstallHint } from "../InstallHint";
import { HeaderNav } from "./HeaderNav";
import { TabBar } from "./TabBar";

/**
 * What stands around every page but cook mode: the header, and on a phone the
 * tab bar.
 *
 * The sections are in one place or the other, never both with one hidden: a
 * phone's header has no room for them, and its tab bar comes after the page in
 * reading order.
 *
 * The Plan page is the one page wider than the rest, by its week's columns,
 * whatever it shows (a failed first load too), so the width does not jump. The
 * header widens with it, so its brand and Settings keep to the page's edges as
 * they do everywhere else.
 */
export function Shell() {
  const phone = useMediaQuery(below(PHONE));
  const measure = useMatch("/plan") ? "max-w-planner" : "max-w-page";

  return (
    // dvh, with vh under it for a browser that does not know the unit. On a
    // phone 100vh is the tall viewport, the one with the browser's toolbars
    // hidden, so a page sized to it is a toolbar taller than the screen and
    // opens with a scrollbar it has nothing to scroll.
    <div className="group/shell flex min-h-screen min-h-dvh flex-col">
      <header
        className={cn(
          "sticky top-0 z-20 border-0 border-b border-solid border-border bg-card",
          "font-sans tracking-normal",
        )}
      >
        <div
          className={cn(
            "mx-auto flex items-center gap-6 px-6 py-2",
            measure,
            "phone:pl-(--page-gutter-left) phone:pr-(--page-gutter-right)",
          )}
        >
          {/* Not a NavLink: the Home tab says when this is home, and once is enough. */}
          <Link
            to="/"
            className={cn(
              "flex min-h-(--control-height-comfortable) shrink-0 items-center gap-2 rounded-md",
              "text-xl font-semibold text-foreground no-underline",
              "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
            )}
          >
            <img src={pot} alt="" className="block size-6" />
            Rude Food
          </Link>
          {!phone && <HeaderNav />}
        </div>
      </header>
      <main
        className={cn(
          "mx-auto w-full flex-1 pt-8 pr-(--page-gutter-right) pb-16 pl-(--page-gutter-left)",
          measure,
          // Clear of the tab bar, which floats over the end of the page.
          "phone:pt-6 phone:pb-[calc(--spacing(16)+var(--tab-bar-height))]",
          // While the install card floats over the end of the page, room to
          // scroll the last row clear of it.
          "group-has-data-[slot=install-hint]/shell:pb-24",
          "phone:group-has-data-[slot=install-hint]/shell:pb-[calc(--spacing(32)+var(--tab-bar-height))]",
        )}
      >
        <Outlet />
      </main>
      {/* After the page in reading order: it is an aside about the app itself,
          and nothing on the page depends on it. Where it appears on screen is
          the card's own business. */}
      <InstallHint />
      {phone && <TabBar />}
    </div>
  );
}
