import { Badge, Card, TextLink } from "@rudehn/ui";
import { useId } from "react";
import { Link } from "react-router-dom";

import type { Affects, RecipeAttention } from "../api";
import { ISSUE_LABELS, NO_SERVINGS_LABEL } from "../issues";
import { recipeIngredientPath, recipeNutritionPath } from "../recipeLink";

/** What a line of "Needs a look" holds up, which decides the list it is in. */
type Holds = "both" | "nutrition" | "price";

/**
 * The lists, in order. A row the recipe has wrong comes first, since one edit
 * to it settles the price and the nutrition together.
 */
const HOLDS: [Holds, string][] = [
  ["both", "Price and nutrition"],
  ["nutrition", "Nutrition"],
  ["price", "Price"],
];

function holds(affects: Affects[]): Holds {
  const price = affects.includes("price");
  const nutrition = affects.includes("nutrition");
  return price && nutrition ? "both" : price ? "price" : "nutrition";
}

interface AttentionLine {
  key: string;
  /** Where the fix is. */
  to: string;
  name: string;
  why: string;
}

/**
 * A recipe's lines sorted by what they hold up, each linked to its fix. A
 * price, or a row the recipe has wrong, is fixed on the row; a food is chosen
 * in the nutrition breakdown; the servings are in the edit form. A row held up
 * for a reason on each side - nothing matched, and no food chosen - is in both
 * lists, since each has its own fix.
 */
function attentionLines(entry: RecipeAttention): Map<Holds, AttentionLine[]> {
  const id = entry.recipe.id;
  const lines = new Map<Holds, AttentionLine[]>(HOLDS.map(([h]) => [h, []]));
  if (entry.no_servings) {
    lines.get("nutrition")!.push({
      key: "servings",
      to: `/recipes/${id}/edit`,
      name: "Whole recipe",
      why: NO_SERVINGS_LABEL,
    });
  }
  for (const row of entry.issues) {
    const held = holds(row.affects);
    lines.get(held)!.push({
      key: String(row.ingredient_id),
      to:
        held === "nutrition"
          ? recipeNutritionPath(id, row.ingredient_id)
          : recipeIngredientPath(id, [row.ingredient_id]),
      name: row.name,
      why: ISSUE_LABELS[row.issue],
    });
  }
  return lines;
}

/**
 * How much of a recipe's price and nutrition is held up: "2 for nutrition ·
 * 1 for price". A row the recipe has wrong is counted in both, since fixing
 * it settles both.
 */
function heldUp(lines: Map<Holds, AttentionLine[]>): string {
  const both = lines.get("both")!.length;
  const counts: [string, number][] = [
    ["nutrition", both + lines.get("nutrition")!.length],
    ["price", both + lines.get("price")!.length],
  ];
  // A no-break space before each dot keeps it with the part before it, so a
  // wrapped line never starts "· 1 for price".
  return counts
    .filter(([, n]) => n > 0)
    .map(([what, n]) => `${n} for ${what}`)
    .join("\u00a0· ");
}

/** One list of a recipe's lines, under what they hold up. */
function AttentionGroup({ heading, lines }: { heading: string; lines: AttentionLine[] }) {
  const headingId = useId();
  return (
    <div>
      {/* Set like an aisle's name over its rows, quiet enough that the
          reasons stay the part that is read. */}
      <p className="m-0 mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase" id={headingId}>
        {heading}
      </p>
      <ul className="m-0 flex list-none flex-col gap-2 p-0" aria-labelledby={headingId}>
        {lines.map((line) => (
          // The reasons line up down the card's right edge, where the eye
          // can run down them. Each link is described by its reason, so a
          // line listed under two headings says why it is under each.
          <li key={line.key} className="flex items-baseline justify-between gap-3">
            <TextLink
              className="min-w-0 text-sm wrap-anywhere"
              aria-describedby={`${headingId}-${line.key}`}
              render={<Link to={line.to} />}
            >
              {line.name}
            </TextLink>
            <Badge id={`${headingId}-${line.key}`} variant="warning" className="shrink-0">
              {line.why}
            </Badge>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Recipes with rows that will price, shop or count wrongly, a card each, for
 * the Ingredients page's "Needs a look" by recipe.
 *
 * Within a recipe the lines are listed under what they hold up - the price,
 * the nutrition, or both - since the fixes differ, and each links to where its
 * fix is.
 *
 * Every card splits at the same place, two fifths for the recipe and three
 * for its lines, rather than at its own longest line: sized to their content,
 * each card's lines began somewhere else and the list read ragged. Split by
 * the card, the lines start at one edge down the whole list and the reasons
 * form a column the eye can run down. On a phone the recipe stands over its
 * lines, a little further off its summary than the lists are from each other,
 * so the first heading does not read as a second line of it.
 */
export function RecipeAttentionList({ entries }: { entries: RecipeAttention[] }) {
  // The cards go straight into the page's column, which spaces them as it
  // does the other grouping's.
  return (
    <>
      {entries.map((entry) => (
        <RecipeAttentionCard key={entry.recipe.id} entry={entry} />
      ))}
    </>
  );
}

/** One recipe's card, named by its title and described by its summary. */
function RecipeAttentionCard({ entry }: { entry: RecipeAttention }) {
  const id = useId();
  const titleId = `${id}-title`;
  const lines = attentionLines(entry);
  return (
    <Card
      as="article"
      aria-labelledby={titleId}
      className="grid grid-cols-5 items-start gap-4 phone:grid-cols-1 phone:gap-2"
    >
      <div className="col-span-2 flex min-w-0 flex-col gap-0.5 phone:col-span-1">
        {/* Quiet, as a staple's name is, so the recipe stands apart from
            the blue links to its lines' fixes. */}
        <TextLink
          id={titleId}
          aria-describedby={`${id}-held`}
          className="font-medium text-foreground no-underline wrap-anywhere hover:underline"
          render={<Link to={`/recipes/${entry.recipe.id}`} />}
        >
          {entry.recipe.title}
        </TextLink>
        <span id={`${id}-held`} className="text-sm text-muted-foreground">
          {heldUp(lines)}
        </span>
      </div>
      <div className="col-span-3 flex min-w-0 flex-col gap-4 phone:col-span-1 phone:mt-1">
        {HOLDS.filter(([held]) => lines.get(held)!.length > 0).map(([held, heading]) => (
          <AttentionGroup key={held} heading={heading} lines={lines.get(held)!} />
        ))}
      </div>
    </Card>
  );
}
