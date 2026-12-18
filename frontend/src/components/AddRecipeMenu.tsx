import { Button, Menu, MenuLinkItem } from "@rudehn/ui";
import { ChevronDown, FileText, Globe, Link as LinkIcon, PenLine, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";

interface Way {
  title: string;
  description: string;
  icon: LucideIcon;
  to: string;
}

/**
 * The ways into the recipe box, most used first: a link is how nearly every
 * recipe arrives. The form reads `import` once, to open on that import with
 * its field ready to paste into.
 */
const ADD_WAYS: readonly Way[] = [
  { title: "Paste a link", description: "From any recipe site", icon: LinkIcon, to: "/recipes/new?import=link" },
  { title: "Search the web", description: "Compare a dozen versions", icon: Globe, to: "/recipes/search" },
  { title: "Paste text", description: "From an email or a note", icon: FileText, to: "/recipes/new?import=text" },
  { title: "Start blank", description: "Type it in yourself", icon: PenLine, to: "/recipes/new" },
];

/**
 * The Recipes page's one primary button, opening the ways to add a recipe.
 * Each way is a link, so it opens in a new tab like any other.
 */
export function AddRecipeMenu() {
  return (
    <Menu
      align="end"
      className="w-70"
      trigger={
        <Button variant="primary">
          Add recipe
          <ChevronDown aria-hidden="true" />
        </Button>
      }
    >
      {ADD_WAYS.map((way) => (
        // The icon sits on the title's line, not between the two lines.
        <MenuLinkItem
          key={way.title}
          icon={way.icon}
          render={<Link to={way.to} />}
          // The board's rows, roomier than a plain item's: 12px in, 12px to the text.
          className="items-start gap-3 px-3 py-2.5 [&>svg]:mt-0.5"
        >
          <span className="flex min-w-0 flex-col">
            <span className="font-semibold">{way.title}</span>
            <span className="text-xs text-muted-foreground">{way.description}</span>
          </span>
        </MenuLinkItem>
      ))}
    </Menu>
  );
}

/** The same ways as links, for an empty recipe box to offer outright. */
export function AddRecipeLinks() {
  return (
    <>
      {ADD_WAYS.map(({ title, icon: Icon, to }) => (
        <Button key={title} variant="outline" render={<Link to={to} />}>
          <Icon aria-hidden="true" />
          {title}
        </Button>
      ))}
    </>
  );
}
