import type { ItemPrice } from "./api";

/**
 * A product's offer price, or null when it has none. A promo of nothing, or
 * of no less than the shelf price, is no offer, whatever the store sent.
 */
export function offerPrice({ regular, promo }: Pick<ItemPrice, "regular" | "promo">): number | null {
  return promo !== null && promo > 0 && promo < regular ? promo : null;
}
