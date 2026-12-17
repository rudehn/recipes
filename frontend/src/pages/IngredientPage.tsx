import {
  Alert,
  Badge,
  Button,
  Card,
  Dialog,
  DialogClose,
  EmptyState,
  TextLink,
  Textarea,
} from "@rudehn/ui";
import { ArrowLeft, ArrowRight, Carrot, Merge, Package, Pencil, RotateCw, TriangleAlert, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import {
  ApiError,
  api,
  type EditedLine,
  type IngredientDetail,
  type IngredientFoodEntry,
  type IngredientLine,
  type IngredientProblem,
  type MergedName,
  type ProductStatus,
  type Reread,
} from "../api";
import { CARD_COLUMN, CARD_LIST } from "../cardList";
import { LineFixer } from "../components/LineFixer";
import { LoadFailure } from "../components/LoadError";
import { MergeDialog, type Merged } from "../components/MergeDialog";
import { FoodPickerModal, FoodSearch } from "../components/Nutrition";
import { Price } from "../components/Price";
import { ProductPickerModal, ProductSearch } from "../components/ProductPicker";
import { SectionHeading } from "../components/SectionHeading";
import { SuggestionRow } from "../components/SuggestionRow";
import { LOOK_FILTER_LABELS, recipeCount, suggestionKey } from "../ingredients";
import { ISSUE_LABELS } from "../issues";
import { formatQuantity } from "../quantity";
import { recipeIngredientPath } from "../recipeLink";
import { capitalized } from "../text";
import { type Action, useAction } from "../useAction";
import { dialogPresence, useDialogData } from "../useDialogData";
import { useLoad } from "../useLoad";
import { kept, neighbour, useRefocus } from "../useRefocus";

/**
 * A row of a card's buttons, wrapping together when they do not fit: a small
 * gap, as the board draws it, since most of the row is ghost buttons whose
 * padding already spaces their words.
 */
const ACTIONS = "flex flex-wrap gap-1";

/** How the product came to be the one it is priced as. */
const PRODUCT_STATUS: Record<ProductStatus, string> = {
  picked: "picked by you",
  auto: "picked automatically",
  not_priced: "not priced, by you",
  no_match: "nothing at your store matched",
  unseen: "not looked up yet",
};

/** What Priced as says when it has no product to show. */
function unpricedText(status: ProductStatus): string {
  const said = capitalized(PRODUCT_STATUS[status]);
  if (status === "unseen") return `${said}: it is matched the first time a list needs it.`;
  // A product was chosen, but Kroger could not be asked about it.
  if (status === "picked" || status === "auto") return `${said}; its price could not be fetched.`;
  return `${said}.`;
}

/**
 * An inline link's hit area made a control tall on a touch screen, without
 * moving its text off the line: an invisible box centred on it.
 */
const UNMERGE_TOUCH =
  "relative pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:top-1/2 " +
  "pointer-coarse:after:h-(--control-height-comfortable) pointer-coarse:after:-translate-y-1/2 pointer-coarse:after:content-['']";

/**
 * The names merged into this one, each with its own Unmerge. One reads as a
 * sentence under the heading; several are a group, each name beside its Unmerge.
 */
function AlsoCalled({
  names,
  unmergeRef,
  onUnmerge,
}: {
  names: MergedName[];
  unmergeRef: (key: string) => (el: HTMLElement | null) => void;
  onUnmerge: (name: MergedName) => void;
}) {
  const unmerge = (m: MergedName, className = "") => (
    <TextLink
      className={`${UNMERGE_TOUCH} ${className}`}
      render={<button type="button" />}
      aria-label={`Unmerge ${m.name}`}
      ref={unmergeRef(m.key)}
      onClick={() => onUnmerge(m)}
    >
      Unmerge
    </TextLink>
  );
  if (names.length === 0) return null;
  if (names.length === 1) {
    const [m] = names;
    return (
      // Room above on a touch screen, so Unmerge's taller hit area stays off the heading.
      <p className="m-0 text-sm text-pretty text-muted-foreground pointer-coarse:pt-2">
        Also called <span className="font-medium text-foreground wrap-anywhere">{m.name}</span> (merged in) ·{" "}
        {unmerge(m)}
      </p>
    );
  }
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground pointer-coarse:gap-y-3 pointer-coarse:pt-2">
      Also called (merged in)
      {names.map((m) => (
        <span key={m.key} className="inline-flex flex-wrap items-center gap-1.5 font-medium text-foreground wrap-anywhere">
          {m.name}
          {unmerge(m, "font-normal")}
        </span>
      ))}
    </p>
  );
}

/**
 * The parts of the page that write, each reporting its own failure. Pick a
 * food is a card of its own beside Counted as, which can still show the
 * ingredient's other foods; Find a product stands in for Priced as, so the
 * two share "store".
 */
type CardName = "page" | "note" | "pantry" | "store" | "nutrition" | "pickFood" | "usedIn" | "suggestions";

/** What Needs a look counts as needing a fix: every problem but a possible duplicate. */
type Fix = Exclude<IngredientProblem, "merge">;
const isFix = (problem: IngredientProblem): problem is Fix => problem !== "merge";

/** A fix card's other ways out, under a rule below its search. */
const OR_ROW = "flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border pt-3";

/** A card's failure, first in its column. */
function CardError({ action }: { action: Action }) {
  return action.error ? (
    <Alert variant="destructive" className="max-w-none">
      {action.error}
    </Alert>
  ) : null;
}

/** A recipe line as the cook reads it: "2 tsp ground cumin". */
function lineText(line: IngredientLine): string {
  const amount = formatQuantity(line.quantity, line.unit);
  return amount ? `${amount} ${line.name}` : line.name;
}

/**
 * What a food row is for: the ingredient itself, or it in a state that makes
 * it another food ("cooked rice" beside "rice"). A staple's capital is
 * dropped after the state word, so "Rice" reads "cooked rice", not "cooked Rice".
 */
function foodLabel(name: string, entry: IngredientFoodEntry): string {
  if (!entry.state) return name;
  const inner = /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
  return `${entry.state} ${inner}`;
}

/**
 * One ingredient's own page: everything decided about it, in one place.
 *
 * The staple, the product and the food are each changed through the
 * endpoint that already changes them, so a choice made here is the same
 * choice the grocery list and the recipe pages see. A 404 is its own state,
 * not a failure: the ingredient's last recipe may simply have been deleted.
 */
export default function IngredientPage() {
  const { key = "" } = useParams();
  const navigate = useNavigate();
  const [missing, setMissing] = useState(false);
  const { data, error, loading, reload } = useLoad<IngredientDetail | null>(
    useCallback(async () => {
      setMissing(false);
      try {
        return await api.ingredient(key);
      } catch (cause) {
        if (cause instanceof ApiError && cause.status === 404) {
          setMissing(true);
          return null;
        }
        throw cause;
      }
    }, [key]),
  );
  // One action per card that writes, so each failure shows in the card it
  // belongs to; starting any clears every other's stale message.
  const actions: Record<CardName, Action> = {
    page: useAction(),
    note: useAction(),
    pantry: useAction(),
    store: useAction(),
    nutrition: useAction(),
    pickFood: useAction(),
    usedIn: useAction(),
    suggestions: useAction(),
  };
  // Where focus goes once an action has replaced the control that had it.
  const refocus = useRefocus();
  const keepStocked = useRef<HTMLButtonElement>(null);
  // The staple panel's In stock / Out of stock: one button, so focus stays on it as it flips.
  const stockToggle = useRef<HTMLButtonElement>(null);
  const changeProduct = useRef<HTMLButtonElement>(null);
  const backToAutomatic = useRef<HTMLButtonElement>(null);
  // Each food's It doesn't count and Back to default, by "skip:" or "reset:" and the food's key.
  const foodButtons = useRef(new Map<string, HTMLElement>());
  const readAllButton = useRef<HTMLButtonElement>(null);
  const nowShopsAs = useRef<HTMLAnchorElement>(null);
  // Each line's Edit line, by the line's id, and the open fixer's first field.
  const fixButtons = useRef(new Map<number, HTMLElement>());
  const fixerQuantity = useRef<HTMLInputElement>(null);
  // Each merged name's Unmerge, by its key; each suggestion's Not the same,
  // by its pair; and the way to merge, where focus goes when neither is left.
  const unmergeButtons = useRef(new Map<string, HTMLElement>());
  const dismissButtons = useRef(new Map<string, HTMLElement>());
  // Through a callback: `dismissRef` is a plain prop, and only a `ref` is
  // known to be called outside render.
  const keepDismiss = useCallback((key: string, el: HTMLElement | null) => kept(dismissButtons, key)(el), []);
  const sameAs = useRef<HTMLButtonElement>(null);
  // Set by a merge into this page, which takes away the suggestion whose
  // Merge opened the dialog: the dialog hands focus to Same as another
  // ingredient instead.
  const mergedHere = useRef(false);
  // Set when a link opened the merge preview: no control on the page opened
  // it, so the dialog hands focus to Same as another ingredient on its way out.
  const openedByLink = useRef(false);
  // Each fix card's search, and the heading: where focus goes as fixes land.
  const heading = useRef<HTMLHeadingElement>(null);
  const productSearch = useRef<HTMLInputElement>(null);
  const foodSearch = useRef<HTMLInputElement>(null);
  const linesId = useId();
  const stapleStatusId = useId();
  // The product, or which of the ingredient's foods.
  const [choosing, setChoosing] = useState<"product" | IngredientFoodEntry | null>(null);
  const [fixing, setFixing] = useState<number | null>(null);
  const [moved, setMoved] = useState<{ name: string; key: string }[]>([]);
  const [rereads, setRereads] = useState<Reread[] | null>(null);

  const location = useLocation();
  const [merging, setMerging] = useState<readonly [string, string] | "pick" | null>(null);
  // The name being unmerged, and whether the banner's Unmerge asked.
  const [unmerging, setUnmerging] = useState<{ key: string; name: string; fromBanner: boolean } | null>(null);
  // Set by the merge that brought the owner here, so the banner can offer
  // to take it back.
  const merged = (location.state as { merged?: Merged } | null)?.merged ?? null;
  // Where the page was opened from, which the back link names, carried
  // through the navigations a merge and an unmerge make.
  const from = (location.state as { from?: string } | null)?.from;
  const cameFrom = from ? { from } : null;

  // Each dialog keeps what it shows while it slides out.
  const productDialog = useDialogData(choosing === "product");
  const foodDialog = useDialogData(choosing !== "product" && choosing);
  const mergeDialog = useDialogData(merging);
  const rereadDialog = useDialogData(rereads);
  const unmergeDialog = useDialogData(unmerging);

  // Opened under a merged-away name: show the target's address, so a link
  // copied from here is the one that keeps working.
  useEffect(() => {
    if (data?.redirected_from) navigate(`/ingredients/${data.key}`, { replace: true });
  }, [data, navigate]);

  // A link may ask for a merge (from Needs a look): open its preview once
  // the page has loaded, then drop the parameter so a reload does not reopen it.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const target = params.get("merge");
    if (data && target && !data.redirected_from) {
      openedByLink.current = true;
      setMerging([data.key, target]);
      setParams({}, { replace: true });
    }
  }, [data, params, setParams]);

  /**
   * Open the merge dialog from a button on the page: the dialog then hands
   * focus back to that button, so no flag of an earlier dialog applies.
   */
  function openMerge(what: readonly [string, string] | "pick") {
    openedByLink.current = false;
    mergedHere.current = false;
    setMerging(what);
  }

  /** A new action starts: whatever an earlier one left on screen is stale. */
  function begin() {
    for (const action of Object.values(actions)) action.clear();
    setMoved([]);
    setChoosing(null);
  }

  /**
   * Run `write` as `card`'s action and load the page again once it is taken,
   * putting focus on `then` if it names where focus goes next.
   */
  async function change(
    card: CardName,
    write: () => Promise<unknown>,
    then?: () => HTMLElement | null | undefined,
  ): Promise<boolean> {
    begin();
    if (!(await actions[card].run(write))) return false;
    if (then) refocus(then);
    reload();
    return true;
  }

  /**
   * Where focus goes once a fix card's fix lands and its card goes: the next
   * fix card's search, or the heading when none is left.
   */
  function nextFix(done: "product" | "food") {
    return () =>
      (done !== "product" && productSearch.current) || (done !== "food" && foodSearch.current) || heading.current;
  }

  async function stopStocking(id: number) {
    if (data!.lines.length > 0) {
      return change("pantry", () => api.deletePantryItem(id), () => keepStocked.current);
    }
    // No recipe uses it, so the staple was all there was of it, and this
    // page would only say there is no such ingredient: go back to the staples,
    // with focus on the view it lands in.
    begin();
    if (await actions.pantry.run(() => api.deletePantryItem(id))) {
      navigate("/ingredients?view=staples", { state: { focus: "view" } });
    }
  }

  /**
   * Lines were saved: load the page again, or say where the ones that moved
   * went, with focus there; `stay` names where focus goes when none moved.
   */
  function saved(edited: EditedLine[], stay: () => HTMLElement | null | undefined) {
    setFixing(null);
    const gone = edited.filter((e) => e.key !== data!.key);
    if (gone.length === 0) {
      refocus(stay);
      reload();
      return;
    }
    // Lines now stand for other ingredients. If that was this one's last
    // reason to exist, go to where the first went; otherwise say where they went.
    if (gone.length === data!.lines.length && !data!.staple) {
      navigate(`/ingredients/${gone[0].key}`);
    } else {
      setMoved(gone.map((e) => ({ name: e.name, key: e.key })));
      refocus(() => nowShopsAs.current);
      reload();
    }
  }

  function unmerge(going: { key: string; fromBanner: boolean }) {
    const names = data!.merged.map((m) => m.key);
    // The banner's Unmerge goes with the banner; a name's is replaced by its neighbour's.
    const next = going.fromBanner
      ? () => sameAs.current
      : neighbour(names, names.indexOf(going.key), unmergeButtons, () => sameAs.current);
    return change(
      "page",
      async () => {
        await api.unmerge(going.key);
        // The banner offers to undo a merge; once any name is unmerged it
        // may be stale, so drop it, keeping where the page was opened from.
        navigate(location.pathname, { replace: true, state: cameFrom });
      },
      next,
    );
  }

  function dismiss(at: number) {
    const keys = data!.suggestions.map(suggestionKey);
    const { from_key, to_key } = data!.suggestions[at];
    return change(
      "suggestions",
      () => api.dismissSuggestion(from_key, to_key),
      neighbour(keys, at, dismissButtons, () => sameAs.current),
    );
  }

  async function readAll() {
    begin();
    await actions.usedIn.run(async () =>
      setRereads(await api.rereadLines(data!.lines.map((l) => l.ingredient_id))),
    );
  }

  if (missing) {
    return (
      <EmptyState
        icon={<Carrot aria-hidden="true" />}
        title="No ingredient called that"
        description="No recipe or staple uses it any more."
        actions={
          <Button variant="outline" render={<Link to="/ingredients?view=all" />}>
            All ingredients
          </Button>
        }
      />
    );
  }
  if (error && !data) {
    return <LoadFailure what="this ingredient" message={error} onRetry={reload} showing={false} />;
  }
  if (!data) return null;

  const staple = data.staple;
  const standing = data.product;
  const choosingFood = foodDialog.data;
  const unmergingShown = unmergeDialog.data;
  const changedReads = (rereadDialog.data ?? []).filter(
    (r) =>
      r.after.name !== r.before.name || r.after.quantity !== r.before.quantity || r.after.unit !== r.before.unit,
  );

  const fixes = data.problems.filter(isFix);
  // Find a product stands in for Priced as; the backend only says no_match of a product it priced.
  const fixingProduct = data.problems.includes("no_match") && standing !== null;
  // Pick a food is for the one food no choice covers; Counted as keeps the others.
  const foodToFix = data.problems.includes("no_food")
    ? (data.foods.find((entry) => entry.status === "none") ?? null)
    : null;
  const countedFoods = data.foods.filter((entry) => entry !== foodToFix);
  // A Might be the same pair naming this ingredient is the likeliest way to
  // price it: the twin may already have a product.
  const twin = data.suggestions.find((s) => s.from_key === data.key || s.to_key === data.key);
  const twinName = twin && (twin.from_key === data.key ? twin.to_name : twin.from_name);
  // The merge is offered in the first fix card's Or: row only, so two cards
  // do not ask it twice. With no twin it is the open merge itself, so the
  // foot's would say it again: it takes the foot's place as where focus
  // falls back to.
  const sameAsInFix = !twin && (fixingProduct || foodToFix !== null);
  const sameAsOr = (
    <Button
      ref={sameAsInFix ? sameAs : undefined}
      variant="outline"
      onClick={() => openMerge(twin ? [twin.from_key, twin.to_key] : "pick")}
    >
      <Merge aria-hidden="true" />
      {twin ? `Same as ${twinName}` : "Same as another ingredient…"}
    </Button>
  );
  // The lines to fix first, so Used in opens on them.
  const lines = data.problems.includes("fix_line")
    ? [...data.lines.filter((l) => l.issue), ...data.lines.filter((l) => !l.issue)]
    : data.lines;

  // While a fix card shows, it is the page's work, and the recipes it would
  // fix sit at the top of the side column, compact; a line to fix is fixed
  // in Used in itself, so then it keeps the main column, full size.
  const compact = fixingProduct || foodToFix !== null;
  const size = compact ? "sm" : "md";
  const usedIn = (
    <Card as="section" aria-label="Used in" className="min-w-0">
      <SectionHeading
        size={compact ? "sm" : "lg"}
        title={`Used in ${recipeCount(data.recipe_count)}`}
        actions={
          data.lines.length > 1 ? (
            // At the right even when a narrow card wraps it under the
            // title, so it stays over the Edit lines.
            <Button ref={readAllButton} variant="ghost" size={size} className="ms-auto" onClick={readAll}>
              <RotateCw aria-hidden="true" />
              Re-read all {data.lines.length} lines
            </Button>
          ) : undefined
        }
      />
      <div className={CARD_COLUMN}>
        <CardError action={actions.usedIn} />
        {moved.length > 0 && (
          <Alert className="max-w-none">
            Now shops as{" "}
            {moved.map((m, n) => (
              <Fragment key={m.key + n}>
                {n > 0 && ", "}
                <TextLink ref={n === 0 ? nowShopsAs : undefined} render={<Link to={`/ingredients/${m.key}`} />}>
                  {m.name}
                </TextLink>
              </Fragment>
            ))}
            .
          </Alert>
        )}
        {data.lines.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">No recipe uses it; it is here as a staple.</p>
        ) : (
          <ul className={CARD_LIST}>
            {lines.map((line) => {
              const id = line.ingredient_id;
              const textId = `${linesId}-${id}`;
              const issueId = `${linesId}-${id}-issue`;
              const about = line.issue ? `${textId} ${issueId}` : textId;
              return (
                <li key={id} className={`${compact ? "py-2.5" : "py-3"} first:pt-0 last:pb-0`}>
                  {fixing === id ? (
                    <div className="flex flex-col gap-1">
                      <span className="text-sm text-muted-foreground wrap-anywhere">{line.recipe_title}</span>
                      <LineFixer
                        line={line}
                        firstFieldRef={fixerQuantity}
                        onStart={begin}
                        onSaved={(edited) => saved([edited], () => fixButtons.current.get(id))}
                        onCancel={() => {
                          setFixing(null);
                          refocus(() => fixButtons.current.get(id));
                        }}
                      />
                    </div>
                  ) : (
                    // Every Edit line at the row's end, however the line wraps.
                    <div className="flex items-center gap-3">
                      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <TextLink
                          className={`self-start font-medium text-foreground no-underline wrap-anywhere hover:underline ${
                            compact ? "text-sm" : ""
                          }`}
                          aria-describedby={about}
                          render={<Link to={recipeIngredientPath(line.recipe_id, [id])} />}
                        >
                          {line.recipe_title}
                        </TextLink>
                        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                          <span
                            id={textId}
                            className={`${compact ? "text-xs" : "text-sm"} text-muted-foreground wrap-anywhere`}
                          >
                            {lineText(line)}
                          </span>
                          {line.issue && (
                            <Badge id={issueId} variant="warning">
                              {ISSUE_LABELS[line.issue]}
                            </Badge>
                          )}
                        </span>
                      </div>
                      <Button
                        ref={kept(fixButtons, id)}
                        className="shrink-0"
                        variant="ghost"
                        size={size}
                        aria-describedby={about}
                        onClick={() => {
                          setFixing(id);
                          refocus(() => fixerQuantity.current);
                        }}
                      >
                        Edit line
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );

  // Back where the owner came from, even once the last fix has landed: Needs a look is where they return.
  const back = from === "look"
    ? { label: "Needs a look", to: "/ingredients?view=look" }
    : { label: "Ingredients", to: "/ingredients" };

  return (
    <div className="flex flex-col">
      {/* As tall as a control, so the arrow and its word are easy to hit; it
          rises by the space above its text so the word, not the box, lines up. */}
      <TextLink
        className="-mt-3 mb-2 inline-flex min-h-(--control-height-comfortable) items-center gap-1.5 self-start text-sm font-medium no-underline hover:underline"
        render={<Link to={back.to} />}
      >
        <ArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        {back.label}
      </TextLink>

      {(merged?.toKey === data.key || actions.page.error || actions.pantry.error || error) && (
        <div className="mb-4 flex flex-col gap-4">
          {merged && merged.toKey === data.key && (
            <Alert
              className="max-w-none"
              action={
                // The same question as Unmerge beside the name: the old name starts
                // fresh rather than getting its picks back, and is told so first.
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setUnmerging({ key: merged.fromKey, name: merged.fromName, fromBanner: true })}
                >
                  Unmerge
                </Button>
              }
            >
              Merged {merged.fromName} into {merged.toName}.
            </Alert>
          )}

          {/* An unmerge that failed: it is about the page's names, not a card. */}
          <CardError action={actions.page} />
          {/* The staple's state heads the page, and its two buttons are the
              header's and the aside's foot: one place for what either refused. */}
          <CardError action={actions.pantry} />

          {error && <LoadFailure what="this ingredient" message={error} onRetry={reload} showing className="" />}
        </div>
      )}

      <header className="mb-6 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1
              ref={heading}
              tabIndex={-1}
              className="m-0 min-w-0 text-3xl font-semibold tracking-tight text-foreground wrap-anywhere outline-none"
            >
              {data.name}
            </h1>
            {/* Together, so a long name moves them under it as one rather
                than leaving the last alone on a line. */}
            {fixes.length > 0 && (
              <span className="flex flex-wrap items-center gap-1.5">
                {fixes.map((fix) => (
                  <Badge key={fix} variant="warning">
                    {LOOK_FILTER_LABELS[fix]}
                  </Badge>
                ))}
              </span>
            )}
          </div>
          <AlsoCalled
            names={data.merged}
            unmergeRef={(key) => kept(unmergeButtons, key)}
            onUnmerge={(m) => setUnmerging({ ...m, fromBanner: false })}
          />
        </div>
        {staple && (
          // One button whatever the stock, so it keeps focus as it flips.
          <div
            className={`flex items-center gap-3 rounded-lg py-2 pr-2 pl-4 phone:basis-full phone:justify-between ${
              staple.in_stock ? "bg-muted" : "bg-warning-subtle"
            }`}
          >
            <span
              id={stapleStatusId}
              className={`inline-flex items-center gap-1.5 text-sm font-medium ${
                staple.in_stock ? "text-muted-foreground" : "text-warning-text"
              }`}
            >
              {!staple.in_stock && <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />}
              {staple.in_stock ? "Staple, in stock" : "Staple, out of stock · on the grocery list"}
            </span>
            <Button
              ref={stockToggle}
              variant="outline"
              aria-describedby={stapleStatusId}
              className="shrink-0"
              onClick={() =>
                change("pantry", () => api.updatePantryItem(staple.id, { in_stock: !staple.in_stock }))
              }
            >
              {staple.in_stock ? "Out of stock" : "In stock"}
            </Button>
          </div>
        )}
      </header>

      {/* On a phone one column: the recipes first, then what is decided about
          it. Just past a phone, the side column gives way first, so it is
          never the wider of the two. */}
      <div className="grid grid-cols-[minmax(0,1fr)_min(--spacing(90),40%)] items-start gap-5 phone:grid-cols-1">
        <div className="flex min-w-0 flex-col gap-5">
          {/* What needs fixing comes first, above the recipes. */}
          {fixingProduct && (
            <Card as="section" aria-label="Find a product" className="min-w-0">
              <SectionHeading title="Find a product" description={<NothingCalled name={data.name} />} />
              <div className={CARD_COLUMN}>
                <CardError action={actions.store} />
                <ProductSearch
                  layout="inline"
                  line={{ key: data.key, product: standing.product }}
                  inputRef={productSearch}
                  onPick={(productId) => change("store", () => api.setMatch(data.key, productId), nextFix("product"))}
                />
                <div className={OR_ROW}>
                  <span className="text-sm text-muted-foreground">Or:</span>
                  {sameAsOr}
                  <Button
                    variant="ghost"
                    onClick={() => change("store", () => api.setMatch(data.key, null), nextFix("product"))}
                  >
                    Don&rsquo;t price this
                  </Button>
                </div>
              </div>
            </Card>
          )}
          {foodToFix && (
            <Card as="section" aria-label="Pick a food" className="min-w-0">
              <SectionHeading
                title="Pick a food"
                description={`No USDA food is chosen for ${foodLabel(data.name, foodToFix)}, so its recipes have no calories. Search in your own words:`}
              />
              <div className={CARD_COLUMN}>
                <CardError action={actions.pickFood} />
                <FoodSearch
                  layout="inline"
                  line={{ key: foodToFix.key, food: foodToFix.food }}
                  inputRef={foodSearch}
                  onPick={(food) =>
                    change("pickFood", () => api.chooseFood(foodToFix.key, food.fdc_id), nextFix("food"))
                  }
                />
                <div className={OR_ROW}>
                  <span className="text-sm text-muted-foreground">Or:</span>
                  {!fixingProduct && sameAsOr}
                  <Button
                    variant="ghost"
                    onClick={() => change("pickFood", () => api.chooseFood(foodToFix.key, null), nextFix("food"))}
                  >
                    It doesn&rsquo;t count
                  </Button>
                </div>
              </div>
            </Card>
          )}
          {!compact && usedIn}
        </div>

        <div className="flex min-w-0 flex-col gap-3">
          {compact && usedIn}
          {standing && !fixingProduct && (
            <Card as="section" aria-label="Priced as" className="min-w-0">
              <SectionHeading size="sm" title="Priced as" />
              <div className={CARD_COLUMN}>
                <CardError action={actions.store} />
                {standing.product ? (
                  <p className="m-0 flex min-w-0 flex-col gap-0.5 text-sm">
                    <span className="font-medium wrap-anywhere">{standing.product.description}</span>
                    <span className="text-xs text-muted-foreground">
                      {standing.product.size}
                      {" · "}
                      <Price product={standing.product} />
                      {` · ${PRODUCT_STATUS[standing.status]}`}
                    </span>
                  </p>
                ) : (
                  <p className="m-0 text-sm text-muted-foreground">{unpricedText(standing.status)}</p>
                )}
                <div className={ACTIONS}>
                  <Button ref={changeProduct} variant="secondary" onClick={() => setChoosing("product")}>
                    Change product
                  </Button>
                  {standing.status !== "not_priced" && (
                    <Button
                      variant="ghost"
                      onClick={() => change("store", () => api.setMatch(data.key, null), () => backToAutomatic.current)}
                    >
                      Don&rsquo;t price this
                    </Button>
                  )}
                  {(standing.status === "picked" || standing.status === "not_priced") && (
                    <Button
                      ref={backToAutomatic}
                      variant="ghost"
                      onClick={() => change("store", () => api.forgetMatch(data.key), () => changeProduct.current)}
                    >
                      Back to automatic
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          )}

          {countedFoods.length > 0 && (
            <Card as="section" aria-label="Counted as" className="min-w-0">
              <SectionHeading size="sm" title="Counted as" />
              <div className={CARD_COLUMN}>
                <CardError action={actions.nutrition} />
                {/* One row per food the lines are counted as: a "cooked rice" line
                    is a food of its own (ADR 8), and its "no food" is cleared on
                    that row, never on rice's. A cooked row is always named, even
                    alone, so a food chosen there is plainly the cooked one. */}
                <ul className={CARD_LIST}>
                  {countedFoods.map((entry) => {
                    const label = foodLabel(data.name, entry);
                    // A choice kept on a key none of the lines is counted under:
                    // shown so it can be undone, and said to reach nothing here.
                    const unused = entry.line_count === 0 && data.lines.length > 0;
                    const counted = entry.status !== "skipped" && entry.food;
                    const about = [
                      counted &&
                        `USDA · ${Math.round(counted.per_100g.kcal)} kcal per 100 g · ${
                          entry.status === "picked" ? "picked by you" : "the default food"
                        }`,
                      unused && "No recipe line is counted as this",
                    ].filter(Boolean);
                    return (
                      <li key={entry.key} className="py-3 first:pt-0 last:pb-0">
                        <div className={CARD_COLUMN} role="group" aria-label={label}>
                          <p className={`m-0 flex min-w-0 flex-col gap-0.5 text-sm${entry.food ? "" : " text-muted-foreground"}`}>
                            {(data.foods.length > 1 || entry.state) && (
                              <span className="text-sm text-muted-foreground">{label}</span>
                            )}
                            <span className="font-medium wrap-anywhere">
                              {entry.status === "skipped"
                                ? "Doesn’t count"
                                : entry.food
                                  ? entry.food.description
                                  : "No food chosen"}
                            </span>
                            {about.length > 0 && (
                              <span className="text-xs text-muted-foreground">{about.join(" · ")}</span>
                            )}
                          </p>
                          <div className={ACTIONS}>
                            <Button variant="secondary" onClick={() => setChoosing(entry)}>
                              {entry.food ? "Change food" : "Choose food"}
                            </Button>
                            {entry.status !== "skipped" && (
                              <Button
                                ref={kept(foodButtons, `skip:${entry.key}`)}
                                variant="ghost"
                                onClick={() =>
                                  change("nutrition", () => api.chooseFood(entry.key, null), () => foodButtons.current.get(`reset:${entry.key}`))
                                }
                              >
                                It doesn&rsquo;t count
                              </Button>
                            )}
                            {(entry.status === "picked" || entry.status === "skipped") && (
                              <Button
                                ref={kept(foodButtons, `reset:${entry.key}`)}
                                variant="ghost"
                                onClick={() =>
                                  change("nutrition", () => api.forgetFood(entry.key), () => foodButtons.current.get(`skip:${entry.key}`))
                                }
                              >
                                Back to default
                              </Button>
                            )}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </Card>
          )}

          <IngredientNote
            ingredient={data.key}
            saved={data.note ?? ""}
            loading={loading}
            action={actions.note}
            onSave={(text) => change("note", () => api.setIngredientNote(data.key, text))}
          />

          {data.suggestions.length > 0 && (
            <Card as="section" aria-label="Might be the same as" className="min-w-0">
              <SectionHeading size="sm" title="Might be the same as" />
              <div className={CARD_COLUMN}>
                <CardError action={actions.suggestions} />
                <ul className={CARD_LIST}>
                  {data.suggestions.map((s, at) => (
                    <SuggestionRow
                      key={suggestionKey(s)}
                      suggestion={s}
                      merge={
                        <Button variant="secondary" onClick={() => openMerge([s.from_key, s.to_key])}>
                          <Merge aria-hidden="true" />
                          Merge
                        </Button>
                      }
                      dismissRef={(el) => keepDismiss(suggestionKey(s), el)}
                      onDismiss={() => dismiss(at)}
                    />
                  ))}
                </ul>
              </div>
            </Card>
          )}

          <div className="flex flex-col items-start pt-1">
            {!sameAsInFix && (
              <Button ref={sameAs} variant="ghost" onClick={() => openMerge("pick")}>
                <Merge aria-hidden="true" />
                Same as another ingredient…
              </Button>
            )}
            {/* Keyed, so the press's button goes with it and focus moves on to the staple panel or back here. */}
            {staple ? (
              <Button key="stop" variant="ghost" onClick={() => stopStocking(staple.id)}>
                <X aria-hidden="true" />
                Stop keeping it as a staple
              </Button>
            ) : (
              <Button
                key="keep"
                ref={keepStocked}
                variant="ghost"
                onClick={() => change("pantry", () => api.addPantryItem(data.name, true), () => stockToggle.current)}
              >
                <Package aria-hidden="true" />
                Keep it as a staple
              </Button>
            )}
          </div>
        </div>
      </div>

      {productDialog.data && standing && (
        <ProductPickerModal
          {...productDialog.dialog}
          line={{
            key: data.key,
            name: data.name,
            product: standing.product,
            hand_picked: standing.status === "picked" || standing.status === "not_priced",
          }}
          onPick={(productId) => change("store", () => api.setMatch(data.key, productId))}
          onForget={() => change("store", () => api.forgetMatch(data.key))}
          onClose={() => setChoosing(null)}
        />
      )}
      {choosingFood && (
        <FoodPickerModal
          {...foodDialog.dialog}
          line={{ key: choosingFood.key, name: foodLabel(data.name, choosingFood), food: choosingFood.food }}
          onPick={(chosen) => change("nutrition", () => api.chooseFood(choosingFood.key, chosen?.fdc_id ?? null))}
          onClose={() => setChoosing(null)}
        />
      )}
      {mergeDialog.data && (
        <MergeDialog
          {...mergeDialog.dialog}
          ingredient={data}
          pair={mergeDialog.data === "pick" ? undefined : mergeDialog.data}
          onClose={() => setMerging(null)}
          finalFocus={() => {
            const here = mergedHere.current || openedByLink.current;
            mergedHere.current = false;
            openedByLink.current = false;
            return here ? sameAs.current : true;
          }}
          onMerged={(done) => {
            mergedHere.current = done.toKey === data.key;
            setMerging(null);
            // What the cards said before the merge is about a page that has moved on.
            begin();
            navigate(`/ingredients/${done.toKey}`, { state: { ...cameFrom, merged: done } });
            // Another ingredient's page starts afresh and loads itself; this
            // one, the target's own, stays where it is and must load again.
            if (done.toKey === data.key) reload();
          }}
        />
      )}
      {rereadDialog.data && (
        <Dialog
          title="Read the lines again"
          {...dialogPresence(rereadDialog.dialog)}
          onOpenChange={(open) => {
            if (!open) setRereads(null);
          }}
          footer={
            <>
              <DialogClose render={<Button variant="outline">Cancel</Button>} />
              <Button
                variant="primary"
                disabled={changedReads.length === 0}
                onClick={() => {
                  const edits = changedReads.map((r) => r.after);
                  setRereads(null);
                  begin();
                  // Focus is asked for once the write is taken, after the
                  // dialog has handed it back, or the hand-back would drop it.
                  void actions.usedIn.run(async () =>
                    saved(
                      await api.editLines(edits),
                      () => readAllButton.current ?? nowShopsAs.current ?? fixButtons.current.values().next().value,
                    ),
                  );
                }}
              >
                Save changes
              </Button>
            </>
          }
        >
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {rereadDialog.data.map((r) => {
              const changed = changedReads.includes(r);
              const line = data.lines.find((l) => l.ingredient_id === r.id)!;
              return (
                <li key={r.id} className="flex flex-col gap-0.5 text-sm">
                  <span className="text-muted-foreground">{lineText({ ...line, ...r.before })}</span>
                  {changed ? (
                    // The arrow is centred on the first line of a reading that wraps.
                    <span className="flex items-start gap-1.5">
                      <ArrowRight aria-hidden="true" className="h-lh w-4 shrink-0" />
                      <span className="min-w-0 wrap-anywhere">
                        <span className="sr-only">now </span>
                        {lineText({ ...line, ...r.after })}
                      </span>
                    </span>
                  ) : (
                    <span className="text-xs text-muted-foreground">unchanged</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Dialog>
      )}
      {unmergingShown && (
        <Dialog
          title={`Unmerge ${unmergingShown.name}?`}
          {...dialogPresence(unmergeDialog.dialog)}
          onOpenChange={(open) => {
            if (!open) setUnmerging(null);
          }}
          footer={
            <>
              <DialogClose render={<Button variant="outline">Cancel</Button>} />
              <Button
                variant="primary"
                onClick={() => {
                  setUnmerging(null);
                  // Focus is asked for once the unmerge is taken, after the
                  // dialog has handed it back, or the hand-back would drop it.
                  void unmerge(unmergingShown);
                }}
              >
                Unmerge
              </Button>
            </>
          }
        >
          <p className="m-0 text-sm">
            “{unmergingShown.name}” goes back to being its own ingredient, with its own grocery line. It
            starts fresh: an automatic product, and its default food if it has one. What moved to{" "}
            {data.name} stays with it.
          </p>
        </Dialog>
      )}
    </div>
  );
}

/**
 * Find a product's opening sentence, naming the store, set as the card's
 * description. Mounted only with that card, so the store is asked for only
 * when it shows; the sentence waits for the answer, so its name does not
 * change under the reader, and a failure only costs the name, so it is not
 * reported.
 */
function NothingCalled({ name }: { name: string }) {
  const { data, loading } = useLoad(useCallback(() => api.pricingStatus().catch(() => null), []));
  if (loading) return null;
  return <>{data?.store?.name ?? "Your store"} has nothing called {name}. Search in your own words:</>;
}

/**
 * The note shown beside every line that is this ingredient, written here.
 *
 * With no note yet the card offers Add a note, which opens the box with
 * focus in it. The box starts again from what is stored whenever that
 * changes - a save, a merge that joined two notes, another ingredient -
 * without remounting, so Save note keeps focus through a save.
 */
function IngredientNote({
  ingredient,
  saved,
  loading,
  action,
  onSave,
}: {
  /** The ingredient's key. */
  ingredient: string;
  saved: string;
  /** Whether the page is loading again, after a save or otherwise. */
  loading: boolean;
  action: Action;
  onSave: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState(saved);
  const [saving, setSaving] = useState(false);
  // The ingredient whose Add a note was pressed: the box stays open for it,
  // even once its note is saved empty, and closes for another ingredient.
  const [addingTo, setAddingTo] = useState<string | null>(null);
  const stored = `${ingredient}:${saved}`;
  const [shown, setShown] = useState(stored);
  if (stored !== shown) {
    setShown(stored);
    setText(saved);
  }
  const refocus = useRefocus();
  const box = useRef<HTMLTextAreaElement>(null);
  const addNote = useRef<HTMLButtonElement>(null);
  const hintId = useId();
  const open = saved.trim() !== "" || addingTo === ingredient;
  const changed = text.trim() !== saved.trim();
  // Not while the reload after a save is in flight either: until it lands
  // the box still differs from the old note, and a second press would send
  // the same note again.
  const ready = changed && !saving && !loading;
  return (
    <Card as="section" aria-label="Note" className="min-w-0">
      <SectionHeading
        size="sm"
        title="Note"
        description="Only you see it, on this ingredient's lines in recipes, cook mode and the grocery list."
        descriptionId={hintId}
      />
      <div className={CARD_COLUMN}>
        <CardError action={action} />
        {open ? (
          <>
            <Textarea
              ref={box}
              autoGrow
              rows={2}
              maxRows={10}
              aria-label="Note"
              aria-describedby={hintId}
              maxLength={2000}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Advice for every recipe that uses this, like what to look for on the label"
            />
            <Button
              className="self-start"
              variant="outline"
              // Not disabled: it keeps focus while it waits, and after the save.
              aria-disabled={!ready}
              onClick={async () => {
                if (!ready) return;
                setSaving(true);
                // A note saved empty closes the box, unless Add a note opened it:
                // focus goes on to Add a note, where it comes back.
                if ((await onSave(text)) && text.trim() === "" && addingTo !== ingredient) {
                  refocus(() => addNote.current);
                }
                setSaving(false);
              }}
            >
              Save note
            </Button>
          </>
        ) : (
          <Button
            ref={addNote}
            className="self-start"
            variant="outline"
            onClick={() => {
              setAddingTo(ingredient);
              // The button goes with the press; focus goes on into the box it opened.
              refocus(() => box.current);
            }}
          >
            <Pencil aria-hidden="true" />
            Add a note
          </Button>
        )}
      </div>
    </Card>
  );
}
