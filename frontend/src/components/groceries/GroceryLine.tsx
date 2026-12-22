import { Badge, Button, TextLink, cn } from "@rudehn/ui";
import { Check } from "lucide-react";
import { Link } from "react-router-dom";

import type { CheaperOption, GroceryItem } from "../../api";
import {
  lineTotal,
  problem,
  productLine,
  sentLabel,
  shelfPrice,
  tableOf,
  type Problem,
} from "../../groceries";
import { recipeIngredientPath } from "../../recipeLink";
import { COMFORTABLE } from "../detail/RecipeActions";
import { NoteMark } from "../NoteMark";
import { money } from "../planner/plan";
import { ProductImage } from "../ProductImage";
import { CheaperMark } from "./CheaperMark";
import { BAND, DETAIL, RULED, TEXT_BUTTON, haveItId, productId } from "./styles";
import { Uses } from "./Uses";

/** What a line can do; the page does it. */
export interface LineActions {
  onHaveIt: (item: GroceryItem) => void;
  /** The shopper did not get what a send covered: it is to buy again. */
  onNotReceived: (item: GroceryItem) => void;
  /** Open the choice of product. */
  onChoose: (item: GroceryItem) => void;
  /** Null for none, undefined for the automatic pick again. */
  onProduct: (item: GroceryItem, productId: string | null | undefined) => void;
}

interface LineProps extends LineActions {
  item: GroceryItem;
  /** The same thing for less, when the store has it. */
  cheaper?: CheaperOption;
  /** Whether a store is set, so there is a product to show and choose. */
  canPrice: boolean;
  /** Whether the prices are still on their way. */
  pending: boolean;
}

/** A marked line's words and picture: still there to read, plainly not to buy. */
const DIM = "opacity-56";

/**
 * Where a problem in the recipe is put right: the recipe, opened on the row.
 * The first recipe that uses the line, since a merged line can come from
 * several and one bad row is enough to doubt the total.
 */
function recipeFix(item: GroceryItem): string | null {
  const use = item.uses[0];
  return use ? recipeIngredientPath(use.recipe_id, [use.ingredient_id]) : null;
}

/** What is wrong with a line, why, and the way to put it right. */
export function ProblemNote({
  item,
  found,
  onChoose,
}: {
  item: GroceryItem;
  found: Problem;
  /** Absent where the product is already being chosen. */
  onChoose?: () => void;
}) {
  const recipe = found.fix === "recipe" ? recipeFix(item) : null;
  return (
    <p className={cn(DETAIL, "mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1")}>
      <Badge variant="warning">{found.label}</Badge>
      <span>
        {/* Held to the words before it, so the link never starts a line alone. */}
        {found.detail}
        {"\u00a0"}
        {recipe && (
          <TextLink render={<Link to={recipe} />} aria-label={`Fix the recipe line for ${item.name}`}>
            Fix
          </TextLink>
        )}
        {found.fix === "product" && onChoose && (
          <button
            type="button"
            className={TEXT_BUTTON}
            aria-label={
              found.label === "Out of stock"
                ? `See other products for ${item.name}`
                : `Fix the product for ${item.name}`
            }
            onClick={onChoose}
          >
            {found.label === "Out of stock" ? "See other products" : "Fix"}
          </button>
        )}
      </span>
    </p>
  );
}

/**
 * What an earlier send says about the line, with the way to take it back. A
 * send Kroger has not answered has no such button: the question about the
 * whole send is asked above the list.
 */
function SentNote({ item, onNotReceived }: Pick<LineProps, "item" | "onNotReceived">) {
  const label = sentLabel(item);
  if (!label) return null;
  return (
    <p className={cn(DETAIL, "mt-1")}>
      {label}
      {item.sent && !item.sent.uncertain && (
        <>
          {" · "}
          <button
            type="button"
            className={TEXT_BUTTON}
            aria-label={`I didn't get this: ${item.name}`}
            onClick={() => onNotReceived(item)}
          >
            I didn&rsquo;t get this
          </button>
        </>
      )}
    </p>
  );
}

/** The ingredient, how much of it, and its note. */
function Name({ item, dim }: { item: GroceryItem; dim: boolean }) {
  return (
    <p className="m-0 text-base text-foreground">
      <span className={cn(dim && DIM)}>
        <span className="font-medium wrap-anywhere">{item.name}</span>
        {item.amounts.length > 0 && (
          <>
            {" "}
            {/* Each amount whole, so a break falls between two and never inside one. */}
            <span className="text-muted-foreground">
              {item.amounts.map((amount, i) => (
                <span key={amount}>
                  {i > 0 && " "}
                  <span className="whitespace-nowrap">
                    {i > 0 && "+ "}
                    {amount}
                  </span>
                </span>
              ))}
            </span>
          </>
        )}
      </span>
      {item.note && <NoteMark note={item.note} name={item.name} ingredientKey={item.key} />}
    </p>
  );
}

/** The one mark a line carries (ADR 14): at home, or in the basket. Not bought either way. */
function HaveIt({ item, onHaveIt }: Pick<LineProps, "item" | "onHaveIt">) {
  const have = item.status === "have";
  return (
    <Button
      id={haveItId(item.key)}
      variant="outline"
      aria-pressed={have}
      aria-label={`Have it: ${item.name}`}
      className={cn("shrink-0 phone:w-25 phone:gap-1 phone:px-0", have && "border-primary bg-accent text-accent-foreground")}
      onClick={() => onHaveIt(item)}
    >
      {have && <Check aria-hidden="true" />}
      Have it
    </Button>
  );
}

/** What the product button is called: what is chosen, and that it can be changed. */
function productName(item: GroceryItem): string {
  if (!item.price) {
    return item.hand_picked
      ? `${item.name}: not priced, your choice. Choose a product`
      : `${item.name}: not priced. Choose a product`;
  }
  const own = item.hand_picked ? ", your pick" : "";
  return `${item.name}: ${item.price.description}${own}. Choose a different product`;
}

const notPriced = (item: GroceryItem) =>
  item.hand_picked ? "Not priced, by you" : "Choose a product";

/** The $ beside a product the store has for less; not on a line not being bought. */
function Saving({ item, cheaper, onProduct }: Pick<LineProps, "item" | "cheaper" | "onProduct">) {
  if (!cheaper || !item.price || item.status !== "to_buy") return null;
  return (
    <span className="shrink-0 text-xs">
      <CheaperMark
        item={item}
        option={cheaper}
        onSwitch={() => onProduct(item, cheaper.product.product_id)}
      />
    </span>
  );
}

/**
 * A line across a wide list: what to buy and why, the product it means, what
 * the week's worth costs, and Have it. Without a store there is no product to
 * show, so the line is only its name and its button.
 */
export function WideLine(props: LineProps) {
  const { item, canPrice, pending, onChoose } = props;
  const { price } = item;
  // Marked or sent: not part of what the shop will cost, and plainly not to buy.
  const have = item.status !== "to_buy";
  const found = problem(item);
  const total = lineTotal(item);
  const shelf = price && shelfPrice(price);
  const table = price && tableOf(price.aisle);
  return (
    <li
      className={cn(
        RULED,
        "grid min-h-16 items-center gap-x-4 px-4 py-2.5",
        canPrice
          ? "grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_--spacing(16)_--spacing(28)]"
          : "grid-cols-[minmax(0,1fr)_--spacing(28)]",
      )}
    >
      <div className="min-w-0">
        <Name item={item} dim={have} />
        <div className={cn(have && DIM)}>
          <Uses item={item} />
        </div>
        <SentNote {...props} />
        {found && (
          <ProblemNote item={item} found={found} onChoose={canPrice ? () => onChoose(item) : undefined} />
        )}
      </div>
      {canPrice && (
        <>
          <div className="flex min-w-0 items-center gap-2">
            {(price || !pending) && (
              <button
                type="button"
                id={productId(item.key)}
                aria-label={productName(item)}
                className={cn(
                  "flex min-h-11 min-w-0 items-center gap-2.5 rounded-sm text-left hover:underline",
                  "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
                  have && DIM,
                )}
                onClick={() => onChoose(item)}
              >
                <ProductImage src={price?.image} />
                {price && shelf ? (
                  <span className={cn(DETAIL, "min-w-0")}>
                    <span className="block wrap-anywhere">
                      {price.description}
                      {table && ` · ${table}`}
                    </span>
                    <span className="block">
                      {price.size && `${price.size} · `}
                      {shelf.was !== null && (
                        <>
                          <s>
                            <span className="sr-only">was </span>
                            {money(shelf.was)}
                          </s>{" "}
                        </>
                      )}
                      <span className={cn(shelf.was !== null && "font-medium text-success-text")}>
                        {money(shelf.now)}
                      </span>
                    </span>
                  </span>
                ) : (
                  <span className={cn(DETAIL, "underline underline-offset-2")}>{notPriced(item)}</span>
                )}
              </button>
            )}
            <Saving {...props} />
          </div>
          {/* Blank on a marked line: it is not part of what the shop will cost. */}
          <p className="m-0 text-right text-sm font-medium text-foreground tabular-nums">
            {!have && total !== null && money(total)}
          </p>
        </>
      )}
      <div className={cn("flex justify-end", COMFORTABLE)}>
        {item.status !== "sent" && <HaveIt {...props} />}
      </div>
    </li>
  );
}

/**
 * A line for the aisle: the picture to match to the shelf, the name and
 * amount, the product on one line with the price after it, and Have it under
 * the thumb. The product opens the choice, where the recipes are named too.
 */
export function PhoneLine(props: LineProps) {
  const { item, canPrice, pending, onChoose } = props;
  const { price } = item;
  const have = item.status !== "to_buy";
  const found = problem(item);
  const total = lineTotal(item);
  return (
    <li className={cn(RULED, "flex min-h-16 items-center gap-3 py-2", BAND)}>
      {price?.image && (
        <span className={cn("shrink-0", have && DIM)}>
          <ProductImage src={price.image} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        {/* Over the product's hit area, which reaches up behind the name. */}
        <div className="relative z-1 w-fit max-w-full">
          <Name item={item} dim={have} />
        </div>
        {canPrice ? (
          (price || !pending) && (
            <div className={cn(DETAIL, "flex min-w-0 items-center gap-2")}>
              <button
                type="button"
                id={productId(item.key)}
                aria-label={productName(item)}
                className={cn(
                  "relative flex min-w-0 rounded-sm text-left",
                  "after:absolute after:-inset-y-3.5 after:-inset-x-1 after:content-['']",
                  "outline-ring focus-visible:outline-2 focus-visible:outline-offset-2",
                  have && DIM,
                )}
                onClick={() => onChoose(item)}
              >
                {price ? (
                  <>
                    <span className="truncate">{productLine(price)}</span>
                    {total !== null && (
                      <span className="shrink-0 whitespace-pre"> · {money(total)}</span>
                    )}
                  </>
                ) : (
                  <span className="underline underline-offset-2">{notPriced(item)}</span>
                )}
              </button>
              <Saving {...props} />
            </div>
          )
        ) : (
          <div className={cn(have && DIM)}>
            <Uses item={item} />
          </div>
        )}
        <SentNote {...props} />
        {found &&
          (canPrice ? (
            <p className="m-0 mt-1 flex">
              <Badge variant="warning">
                {found.label === "Out of stock" ? "Out of stock at this store" : found.label}
              </Badge>
            </p>
          ) : (
            <ProblemNote item={item} found={found} />
          ))}
      </div>
      {item.status !== "sent" && (
        <div className={COMFORTABLE}>
          <HaveIt {...props} />
        </div>
      )}
    </li>
  );
}
