import { cn } from "@rudehn/ui";
import { Link, Outlet } from "react-router-dom";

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
 * reading order. `shell` and `page` are the hooks the old stylesheet hangs the
 * frame on, and other rules select through them.
 */
export function Shell() {
  const phone = useMediaQuery(below(PHONE));

  return (
    <div className="shell">
      <header
        className={cn(
          "sticky top-0 z-(--legacy-z-topbar) border-0 border-b border-solid border-border bg-card",
          "font-sans tracking-normal",
        )}
      >
        <div
          className={cn(
            "mx-auto flex max-w-(--legacy-width-page) items-center gap-6 px-6 py-2",
            // The Plan page is wider than the rest, so the brand and Settings
            // go out with it and stay over the page's edges.
            "in-[.shell:has(.planner-page)]:max-w-(--legacy-width-planner)",
            "phone:pl-(--legacy-page-gutter-left) phone:pr-(--legacy-page-gutter-right)",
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
      <main className="page">
        <Outlet />
      </main>
      {/* After the page in reading order: it is an aside about the app itself,
          and nothing on the page depends on it. Where it appears on screen is
          the stylesheet's business. */}
      <InstallHint />
      {phone && <TabBar />}
    </div>
  );
}
