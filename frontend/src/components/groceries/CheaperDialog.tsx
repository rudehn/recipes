import { Alert, Button, Dialog, cn } from "@rudehn/ui";

import type { CheaperOption, GroceryItem } from "../../api";
import { LoadFailure } from "../LoadError";
import { money } from "../planner/plan";
import { ProductImage } from "../ProductImage";
import { PLAIN_LIST, RULED } from "./styles";

const NOTE = "m-0 text-sm text-pretty text-muted-foreground";

/**
 * Every line the store has the same thing for less, in one place: another
 * brand or size, never another cut. Switching is the shopper's, a line at a
 * time, and makes the product their pick like any other.
 */
export function CheaperDialog({
  open,
  onClose,
  lines,
  cheaper,
  pending,
  error,
  onRetry,
  failed,
  onSwitch,
}: {
  open: boolean;
  onClose: () => void;
  lines: GroceryItem[];
  cheaper: ReadonlyMap<string, CheaperOption>;
  pending: boolean;
  error: string | null;
  onRetry: () => void;
  /** Why the last change did not go through. */
  failed: string | null;
  onSwitch: (item: GroceryItem, productId: string) => void;
}) {
  const found = lines.flatMap((item) => {
    const option = cheaper.get(item.key);
    return option && item.price && item.status === "to_buy" ? [{ item, option }] : [];
  });
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Cheaper products"
      description="The same thing in another brand or size, for this week's amount."
    >
      {failed && (
        <Alert variant="destructive" className="mb-4 max-w-none">
          {failed}
        </Alert>
      )}
      <div aria-live="polite">
        {pending && <p className={NOTE}>Looking for cheaper products…</p>}
        {error && (
          <LoadFailure
            inCard
            what="cheaper products"
            message={error}
            onRetry={onRetry}
            showing={false}
          />
        )}
        {!pending && !error && found.length === 0 && (
          <p className={NOTE}>Nothing on the list is cheaper in another brand or size.</p>
        )}
        {found.length > 0 && (
          <ul className={PLAIN_LIST}>
            {found.map(({ item, option: { product, saves } }) => (
              <li key={item.key} className={cn(RULED, "flex items-center gap-3 py-3 first:pt-0")}>
                <ProductImage src={product.image} />
                <div className="min-w-0 flex-1">
                  <p className="m-0 text-sm font-medium text-foreground wrap-anywhere">
                    {item.name}
                  </p>
                  <p className="m-0 text-xs text-muted-foreground wrap-anywhere">
                    {product.description}
                    {product.size && ` · ${product.size}`}
                  </p>
                  <p className="m-0 text-xs font-medium text-success-text">
                    {money(product.estimated ?? product.promo ?? product.regular)}, saves{" "}
                    {money(saves)}
                  </p>
                </div>
                <Button
                  variant="outline"
                  aria-label={`Switch ${item.name} to ${product.description}`}
                  onClick={() => onSwitch(item, product.product_id)}
                >
                  Switch
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
