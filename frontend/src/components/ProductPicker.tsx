import { Badge, Button, Dialog, Input, cn } from "@rudehn/ui";
import { useCallback, useMemo, useRef, useState, type ReactNode, type Ref } from "react";

import { Link } from "react-router-dom";

import { api, type CostLine } from "../api";
import { offerPrice } from "../price";
import { useDebounced } from "../useDebounced";
import { dialogPresence, type DialogPresence } from "../useDialogData";
import { useLoad } from "../useLoad";
import { InlineResults } from "./InlineResults";
import { Price } from "./Price";
import { ProductImage } from "./ProductImage";
import {
  PICKER_CHOSEN,
  PICKER_DESCRIPTION,
  PICKER_FIGURE,
  PICKER_LIST,
  PICKER_NOTE,
  PICKER_ROW,
  PICKER_SEARCH,
  PICKER_SKIP,
} from "./pickerStyles";

const money = (n: number) => `$${n.toFixed(2)}`;

/**
 * Choose which product an ingredient means, from the recipe page or a pasted
 * shopping list.
 *
 * The grocery list's correction for a recipe row: the same alternatives, the
 * same "don't price this" and the same way back, pinned under the same key,
 * so a choice made here is the one the list uses too. It opens searched for
 * the ingredient's own name and takes words of the cook's own, which is the
 * way out when that name is one the shop would never use - a misspelling
 * finds nothing however many times it is searched for.
 */
export function ProductPickerModal({
  line,
  onPick,
  onForget,
  onClose,
  offerNone = true,
  ingredientKey,
  intro,
  open = true,
  onOpenChangeComplete,
}: DialogPresence & {
  line: Pick<CostLine, "key" | "name" | "product" | "hand_picked">;
  /** Null: the ingredient is not to be priced. */
  onPick: (productId: string | null) => void;
  onForget: () => void;
  onClose: () => void;
  /**
   * Whether "don't price this" is on offer. A pasted list leaves it out: a
   * line there that is not wanted is taken off the order, and the remembered
   * "no product" would quietly unprice every recipe using it.
   */
  offerNone?: boolean;
  /** Where the ingredient's own page is; absent where there is none, as for a pasted line. */
  ingredientKey?: string;
  /** What to know before choosing, above the search: why the line is here, what is wrong with it. */
  intro?: ReactNode;
}) {
  const searchBox = useRef<HTMLInputElement>(null);

  return (
    <Dialog
      title={`Product for “${line.name}”`}
      {...dialogPresence({ open, onOpenChangeComplete })}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      initialFocus={searchBox}
    >
      {intro}
      <ProductSearch line={line} onPick={onPick} layout="dialog" inputRef={searchBox}>
        {offerNone && (
          <button type="button" className={PICKER_SKIP} onClick={() => onPick(null)}>
            Don&rsquo;t price this
          </button>
        )}
        {line.hand_picked && (
          <button type="button" className={PICKER_SKIP} onClick={onForget}>
            Back to the automatic pick
          </button>
        )}
        {ingredientKey && (
          <Link className={PICKER_SKIP} to={`/ingredients/${ingredientKey}`}>
            Open {line.name}&rsquo;s page
          </Link>
        )}
      </ProductSearch>
    </Dialog>
  );
}

/**
 * The search for a product, without a dialog around it.
 *
 * Opens searched for the ingredient's own name and holds the query, the
 * debounce and the load itself, so the dialog and an ingredient's page choose
 * the same way. `"dialog"` is the legacy modal body; `"inline"` is for a page.
 */
export function ProductSearch({
  line,
  onPick,
  layout,
  inputRef,
  children,
}: {
  line: Pick<CostLine, "key" | "product">;
  onPick: (productId: string) => void;
  layout: "dialog" | "inline";
  /** For a dialog's `initialFocus`. */
  inputRef?: Ref<HTMLInputElement>;
  /** Dialog layout only: rows that follow the products in the same list. */
  children?: ReactNode;
}) {
  const own = line.key.split("-").join(" ");
  const [query, setQuery] = useState(own);
  // Set by the inline Search button so a submit does not wait out the debounce;
  // typing again hands the search back to it.
  const [submitted, setSubmitted] = useState<string | null>(null);
  const debounced = useDebounced(query.trim());
  const search = submitted ?? debounced;
  const { data, error, loading } = useLoad(
    useCallback(
      () => api.matchAlternatives(line.key, search && search !== own ? search : undefined),
      [line.key, search, own],
    ),
  );

  // The product in force is listed even when this search did not turn it up,
  // so something is always marked as chosen. See the grocery list's panel.
  const options = useMemo(() => {
    const found = data ?? [];
    const current = line.product;
    if (!current || found.some((o) => o.product_id === current.product_id)) return found;
    return [current, ...found];
  }, [data, line.product]);

  const empty = error ?? (loading ? "Looking…" : "Nothing at this store matches that.");

  if (layout === "inline") {
    return (
      <div className="flex flex-col gap-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setSubmitted(query.trim());
          }}
        >
          <Input
            ref={inputRef}
            aria-label="Search products"
            placeholder="Search this store…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSubmitted(null);
            }}
          />
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
        {options.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{empty}</p>
        ) : (
          <InlineResults
            search={search}
            // The product in force first, so it is among the few shown.
            items={[
              ...options.filter((o) => o.product_id === line.product?.product_id),
              ...options.filter((o) => o.product_id !== line.product?.product_id),
            ]}
            row={(option) => (
              <li key={option.product_id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                <ProductImage src={option.image} />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-sm font-medium text-foreground wrap-anywhere">
                    {option.description}
                  </span>
                  {/* The price as Priced as reads it, so an offer looks the same in both. */}
                  <span className="text-sm text-muted-foreground">
                    {option.size && <>{option.size} · </>}
                    <Price product={option} />
                    {option.aisle && <> · {option.aisle}</>}
                  </span>
                </span>
                {option.product_id === line.product?.product_id ? (
                  <Badge variant="success">In use</Badge>
                ) : (
                  <Button
                    variant="secondary"
                    aria-label={`Use ${option.description}`}
                    onClick={() => onPick(option.product_id)}
                  >
                    Use this
                  </Button>
                )}
              </li>
            )}
          />
        )}
      </div>
    );
  }

  return (
    <>
      <div className={PICKER_SEARCH}>
        <Input
          ref={inputRef}
          aria-label="Search products"
          placeholder="Search this store…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className={PICKER_LIST}>
        {options.map((option) => {
          const chosen = option.product_id === line.product?.product_id;
          return (
            <button
              key={option.product_id}
              type="button"
              className={cn(PICKER_ROW, chosen && PICKER_CHOSEN)}
              aria-pressed={chosen}
              onClick={() => onPick(option.product_id)}
            >
              <ProductImage src={option.image} />
              <span className={PICKER_DESCRIPTION}>
                {option.description}
                {option.size && ` · ${option.size}`}
              </span>
              <span className={PICKER_FIGURE}>{money(offerPrice(option) ?? option.regular)}</span>
            </button>
          );
        })}
        {options.length === 0 && <p className={PICKER_NOTE}>{empty}</p>}
        {children}
      </div>
    </>
  );
}
