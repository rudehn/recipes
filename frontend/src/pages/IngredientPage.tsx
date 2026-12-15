import { Button, Card, CardHeader, Dialog, DialogClose, EmptyState, Switch } from "@rudehn/ui";
import { Carrot } from "lucide-react";
import { Fragment, useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";

import {
  ApiError,
  api,
  type EditedLine,
  type IngredientDetail,
  type IngredientFoodEntry,
  type IngredientLine,
  type Reread,
} from "../api";
import { LineFixer } from "../components/LineFixer";
import { LoadFailure } from "../components/LoadError";
import { MergeDialog, type Merged } from "../components/MergeDialog";
import { FoodPickerModal } from "../components/Nutrition";
import { ProductPickerModal } from "../components/ProductPicker";
import { SuggestionRow } from "../components/SuggestionRow";
import { Banner, PageHead } from "../components/ui";
import { ISSUE_LABELS } from "../issues";
import { formatQuantity } from "../quantity";
import { recipeIngredientPath } from "../recipeLink";
import { useAction } from "../useAction";
import { useAutoGrow } from "../useAutoGrow";
import { dialogPresence, useDialogData } from "../useDialogData";
import { useLoad } from "../useLoad";

const money = (n: number) => `$${n.toFixed(2)}`;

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
  const { data, error, reload } = useLoad<IngredientDetail | null>(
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
  const action = useAction();
  // The product, or which of the ingredient's foods.
  const [choosing, setChoosing] = useState<"product" | IngredientFoodEntry | null>(null);
  const [fixing, setFixing] = useState<number | null>(null);
  const [moved, setMoved] = useState<{ name: string; key: string }[]>([]);
  const [rereads, setRereads] = useState<Reread[] | null>(null);

  const location = useLocation();
  const [merging, setMerging] = useState<readonly [string, string] | "pick" | null>(null);
  const [unmerging, setUnmerging] = useState<{ key: string; name: string } | null>(null);
  // Set by the merge that brought the owner here, so the banner can offer
  // to take it back.
  const merged = (location.state as { merged?: Merged } | null)?.merged ?? null;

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
      setMerging([data.key, target]);
      setParams({}, { replace: true });
    }
  }, [data, params, setParams]);

  async function change(write: () => Promise<unknown>) {
    setChoosing(null);
    if (await action.run(write)) reload();
  }

  async function stopStocking(id: number) {
    if (data!.lines.length > 0) return change(() => api.deletePantryItem(id));
    // No recipe uses it, so the staple was all there was of it, and this
    // page would only say there is no such ingredient: go back to the staples.
    if (await action.run(() => api.deletePantryItem(id))) navigate("/ingredients?view=staples");
  }

  function saved(edited: EditedLine[]) {
    setFixing(null);
    const gone = edited.filter((e) => e.key !== data!.key);
    if (gone.length === 0) {
      reload();
      return;
    }
    // Lines now stand for other ingredients. If that was this one's last
    // reason to exist, go to where the first went; otherwise say where they went.
    if (gone.length === data!.lines.length && !data!.staple) {
      navigate(`/ingredients/${gone[0].key}`);
    } else {
      setMoved(gone.map((e) => ({ name: e.name, key: e.key })));
      reload();
    }
  }

  async function readAll() {
    await action.run(async () => setRereads(await api.rereadLines(data!.lines.map((l) => l.ingredient_id))));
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

  return (
    <div className="ingredient-layout">
      <PageHead title={data.name} sub={`${data.recipe_count} recipe${data.recipe_count === 1 ? "" : "s"}`} />

      {data.merged.length > 0 && (
        <div className="also-called">
          Also called{" "}
          {data.merged.map((m) => (
            <span key={m.key} className="merged-name">
              {m.name}
              <Button
                variant="outline"
                size="sm"
                aria-label={`Unmerge ${m.name}`}
                onClick={() => setUnmerging(m)}
              >
                Unmerge
              </Button>
            </span>
          ))}
        </div>
      )}

      {merged && merged.toKey === data.key && (
        <Banner tone="notice" spaced>
          <span>
            Merged {merged.fromName} into {merged.toName}.
          </span>
          {/* The same question as Unmerge beside the name: the old name starts
              fresh rather than getting its picks back, and is told so first. */}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setUnmerging({ key: merged.fromKey, name: merged.fromName })}
          >
            Unmerge
          </Button>
        </Banner>
      )}

      {action.error && (
        <Banner tone="error" spaced>
          {action.error}
        </Banner>
      )}

      <IngredientNote
        key={`${data.key}:${data.note ?? ""}`}
        saved={data.note ?? ""}
        onSave={(text) => change(() => api.setIngredientNote(data.key, text))}
      />

      <Card as="section" aria-label="Pantry">
        <CardHeader title="Pantry" />
        <div className="ingredient-facts">
          {!staple && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => change(() => api.addPantryItem(data.name, true))}
            >
              Keep stocked
            </Button>
          )}
          {staple && (
            <Switch
              label="In stock"
              checked={staple.in_stock}
              onCheckedChange={(checked) => change(() => api.updatePantryItem(staple.id, { in_stock: checked }))}
            />
          )}
          {staple && (
            <Button size="sm" variant="destructive" onClick={() => stopStocking(staple.id)}>
              Stop keeping stocked
            </Button>
          )}
        </div>
      </Card>

      {standing && (
        <Card as="section" aria-label="At your store">
          <CardHeader title="At your store" />
          <div className="ingredient-facts">
            {standing.product ? (
              <p className="fact">
                <span className="what">{standing.product.description}</span>
                <span className="detail">
                  {standing.product.size} · {money(standing.product.promo ?? standing.product.regular)}
                  {standing.status === "picked" && <span className="chosen-by"> · your pick</span>}
                  {standing.status === "auto" && <span> · automatic</span>}
                </span>
              </p>
            ) : (
              <p className="fact muted">
                {standing.status === "not_priced"
                  ? "Not priced, by your choice"
                  : standing.status === "no_match"
                    ? "Nothing at your store matched"
                    : standing.status === "unseen"
                      ? "Not priced yet: it is matched the first time a list needs it"
                      : standing.status === "auto"
                        ? "Matched automatically; its price could not be fetched"
                        : "Your pick; its price could not be fetched"}
              </p>
            )}
            <div className="fact-actions">
              <Button variant="outline" size="sm" onClick={() => setChoosing("product")}>
                Change product
              </Button>
              {standing.status !== "not_priced" && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => change(() => api.setMatch(data.key, null))}
                >
                  Don&rsquo;t price this
                </Button>
              )}
              {(standing.status === "picked" || standing.status === "not_priced") && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => change(() => api.forgetMatch(data.key))}
                >
                  Back to automatic
                </Button>
              )}
            </div>
          </div>
        </Card>
      )}

      <Card as="section" aria-label="Nutrition">
        <CardHeader title="Nutrition" />
        {/* One row per food the lines are counted as: a "cooked rice" line
            is a food of its own (ADR 8), and its "no food" is cleared on
            that row, never on rice's. A cooked row is always named, even
            alone, so a food chosen there is plainly the cooked one. */}
        <div className="ingredient-foods">
          {data.foods.map((entry) => {
            const label = foodLabel(data.name, entry);
            // A choice kept on a key none of the lines is counted under:
            // shown so it can be undone, and said to reach nothing here.
            const unused = entry.line_count === 0 && data.lines.length > 0;
            return (
              <div key={entry.key} className="ingredient-facts" role="group" aria-label={label}>
                <p className={`fact${entry.food ? "" : " muted"}`}>
                  {(data.foods.length > 1 || entry.state) && <span className="for">{label}</span>}
                  <span className="what">
                    {entry.status === "skipped"
                      ? "Doesn't count"
                      : entry.food
                        ? entry.food.description
                        : "No food chosen"}
                  </span>
                  {(entry.status === "picked" || unused) && (
                    <span className="detail">
                      {entry.status === "picked" && <span className="chosen-by">your choice</span>}
                      {entry.status === "picked" && unused && " · "}
                      {unused && "No recipe line is counted as this"}
                    </span>
                  )}
                </p>
                <div className="fact-actions">
                  <Button variant="outline" size="sm" onClick={() => setChoosing(entry)}>
                    {entry.food ? "Change food" : "Choose food"}
                  </Button>
                  {entry.status !== "skipped" && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => change(() => api.chooseFood(entry.key, null))}
                    >
                      It doesn&rsquo;t count
                    </Button>
                  )}
                  {(entry.status === "picked" || entry.status === "skipped") && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => change(() => api.forgetFood(entry.key))}
                    >
                      Back to default
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <Card as="section" aria-label="Used in">
        <CardHeader
          title="Used in"
          actions={
          data.lines.length > 1 ? (
            <Button variant="outline" size="sm" onClick={readAll}>
              Read all {data.lines.length} lines again
            </Button>
          ) : undefined}
        />
        {moved.length > 0 && (
          <Banner tone="notice" spaced>
            {/* One span: the banner lays out each child as its own item. */}
            <span>
              Now shops as{" "}
              {moved.map((m, n) => (
                <Fragment key={m.key + n}>
                  {n > 0 && ", "}
                  <Link to={`/ingredients/${m.key}`}>{m.name}</Link>
                </Fragment>
              ))}
              .
            </span>
          </Banner>
        )}
        {data.lines.length === 0 ? (
          <p className="empty-note">No recipe uses it; it is here as a staple.</p>
        ) : (
          <ul className="ingredient-lines">
            {data.lines.map((line) =>
              fixing === line.ingredient_id ? (
                <li key={line.ingredient_id}>
                  <span className="recipe">{line.recipe_title}</span>
                  <LineFixer line={line} onSaved={(edited) => saved([edited])} onCancel={() => setFixing(null)} />
                </li>
              ) : (
                <li key={line.ingredient_id}>
                  <span className="recipe">{line.recipe_title}</span>
                  <span className="line">
                    <Link to={recipeIngredientPath(line.recipe_id, [line.ingredient_id])}>{lineText(line)}</Link>
                    {line.issue && <span className="issue-tag">{ISSUE_LABELS[line.issue]}</span>}
                    <Button
                      size="sm"
                      variant={line.issue ? "primary" : "outline"}
                      onClick={() => setFixing(line.ingredient_id)}
                    >
                      Fix
                    </Button>
                  </span>
                </li>
              ),
            )}
          </ul>
        )}
      </Card>

      {data.suggestions.length > 0 && (
        <Card as="section" aria-label="Might be the same as" className="suggestions-card">
          <CardHeader title="Might be the same as" />
          {data.suggestions.map((s) => (
            <SuggestionRow
              key={`${s.from_key}|${s.to_key}`}
              suggestion={s}
              merge={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setMerging([s.from_key, s.to_key])}
                >
                  Merge
                </Button>
              }
              onDismiss={() => change(() => api.dismissSuggestion(s.from_key, s.to_key))}
            />
          ))}
        </Card>
      )}

      <div className="ingredient-merge">
        <Button
          variant="outline"
          onClick={() => setMerging("pick")}
        >
          Same as another ingredient…
        </Button>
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
          onPick={(productId) => change(() => api.setMatch(data.key, productId))}
          onForget={() => change(() => api.forgetMatch(data.key))}
          onClose={() => setChoosing(null)}
        />
      )}
      {choosingFood && (
        <FoodPickerModal
          {...foodDialog.dialog}
          line={{ key: choosingFood.key, name: foodLabel(data.name, choosingFood), food: choosingFood.food }}
          onPick={(chosen) => change(() => api.chooseFood(choosingFood.key, chosen?.fdc_id ?? null))}
          onClose={() => setChoosing(null)}
        />
      )}
      {mergeDialog.data && (
        <MergeDialog
          {...mergeDialog.dialog}
          ingredient={data}
          pair={mergeDialog.data === "pick" ? undefined : mergeDialog.data}
          onClose={() => setMerging(null)}
          onMerged={(done) => {
            setMerging(null);
            navigate(`/ingredients/${done.toKey}`, { state: { merged: done } });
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
                  void action.run(async () => saved(await api.editLines(edits)));
                }}
              >
                Save changes
              </Button>
            </>
          }
        >
          <ul className="reread-list">
            {rereadDialog.data.map((r) => {
              const changed = changedReads.includes(r);
              return (
                <li key={r.id}>
                  <span className="before">{lineText({ ...data.lines.find((l) => l.ingredient_id === r.id)!, ...r.before })}</span>
                  {changed ? (
                    <span className="after">→ {lineText({ ...data.lines.find((l) => l.ingredient_id === r.id)!, ...r.after })}</span>
                  ) : (
                    <span className="unchanged">unchanged</span>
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
                  const going = unmergingShown;
                  setUnmerging(null);
                  // The banner offers to undo a merge; once any name is unmerged it
                  // may be stale, so drop it.
                  void change(async () => {
                    await api.unmerge(going.key);
                    navigate(location.pathname, { replace: true, state: null });
                  });
                }}
              >
                Unmerge
              </Button>
            </>
          }
        >
          <p>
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
 * The note shown beside every line that is this ingredient, written here.
 *
 * Keyed by the saved note in its parent, so a save (or a merge that joined two
 * notes) starts the box again from what is now stored.
 */
function IngredientNote({
  saved,
  onSave,
}: {
  saved: string;
  onSave: (text: string) => Promise<unknown>;
}) {
  const [text, setText] = useState(saved);
  const [saving, setSaving] = useState(false);
  const field = useAutoGrow(text);
  const changed = text.trim() !== saved.trim();
  return (
    <Card as="section" aria-label="Note">
      <CardHeader title="Note" />
      <div className="ingredient-facts ingredient-note">
        <textarea
          ref={field}
          className="note-input"
          aria-label="Note"
          rows={2}
          maxLength={2000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Advice for every recipe that uses this, like what to look for on the label"
        />
        <p className="fact muted">Shown as a (!) beside this ingredient in every recipe and on the grocery list.</p>
        <div className="fact-actions">
          <Button variant="outline" size="sm" disabled={!changed || saving}
            onClick={async () => {
              setSaving(true);
              await onSave(text);
              setSaving(false);
            }}>
            Save note
          </Button>
        </div>
      </div>
    </Card>
  );
}
