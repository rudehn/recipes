import type { ItemPrice } from "../api";

const money = (n: number) => `$${n.toFixed(2)}`;

/**
 * A product's offer price, or null when it has none. A promo of nothing, or
 * of no less than the shelf price, is no offer, whatever the store sent.
 */
export function offerPrice({ regular, promo }: Pick<ItemPrice, "regular" | "promo">): number | null {
  return promo !== null && promo > 0 && promo < regular ? promo : null;
}

/** A product's price: the shelf price struck through beside an offer, when there is one. */
export function Price({ product }: { product: Pick<ItemPrice, "regular" | "promo"> }) {
  const { regular } = product;
  const promo = offerPrice(product);
  if (promo === null) return <>{money(regular)}</>;
  return (
    <>
      <s>
        <span className="sr-only">was </span>
        {money(regular)}
      </s>{" "}
      <span className="text-success-text">{money(promo)} with offer</span>
    </>
  );
}
