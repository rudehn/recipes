import { cn } from "@rudehn/ui";

import type { CheaperOption, GroceryItem } from "../../api";
import { money } from "../planner/plan";
import { InfoMark } from "../NoteMark";
import { NOTE_ACTION } from "../noteStyles";
import { ProductImage } from "../ProductImage";

/**
 * The $ beside a line whose product the store has for less: the same thing to
 * buy, another brand or size, for the amount this week's meals need. Said,
 * never done: switching is the shopper's tap.
 */
export function CheaperMark({
  item,
  option,
  onSwitch,
}: {
  item: GroceryItem;
  option: CheaperOption;
  onSwitch: () => void;
}) {
  const { product } = option;
  return (
    <InfoMark label={`${item.name}: ${money(option.saves)} cheaper`} glyph="$" tone="saving">
      <span>Cheaper at your store for this week&rsquo;s amount:</span>
      <span className="flex items-center gap-2.5">
        <ProductImage src={product.image} />
        <span>
          {product.description}
          {product.size && ` · ${product.size}`}
          <span className="mt-0.5 block font-semibold text-success-text">
            {money(product.estimated ?? product.promo ?? product.regular)}, saves{" "}
            {money(option.saves)}
          </span>
        </span>
      </span>
      <button type="button" className={cn(NOTE_ACTION, "cursor-pointer")} onClick={onSwitch}>
        Switch to it
      </button>
    </InfoMark>
  );
}
