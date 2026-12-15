import { Alert, Button, Card, CardHeader, EmptyState, Field, Input, PageHeader, TextLink } from "@rudehn/ui";
import { Pencil, ShoppingCart, Tag, Trash2 } from "lucide-react";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";

import { api, type LabelUsage, type Store } from "../api";
import { LoadFailure } from "../components/LoadError";
import { formatWhen } from "../dates";
import { below, PHONE } from "../layout";
import { useAction } from "../useAction";
import { useMediaQuery } from "../useMediaQuery";
import { errorMessage, useLoad } from "../useLoad";

/**
 * Where the Kroger store is chosen.
 *
 * Choosing one is not really a preference. Kroger returns no price at all
 * without a store, so until this is set there is nothing for the rest of the
 * pricing features to show - which is why the page says so plainly rather
 * than leaving an empty field to be discovered.
 *
 * The search runs on its own state rather than through `useAction`, which is
 * about putting the screen back when a *write* fails. Searching writes
 * nothing and has nothing to undo.
 */
export default function SettingsPage() {
  const {
    data: status,
    error: loadError,
    reload,
  } = useLoad(useCallback(() => api.pricingStatus(), []));
  const [zip, setZip] = useState("");
  const [results, setResults] = useState<Store[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const action = useAction();

  // Choosing a store unmounts its row's button, and changing it unmounts
  // Change store, which would drop keyboard focus to the page. Focus goes to
  // what took the button's place, once the reloaded status has drawn it.
  const changeStoreButton = useRef<HTMLButtonElement>(null);
  const zipField = useRef<HTMLInputElement>(null);
  const [refocus, setRefocus] = useState<"change store" | "zip" | null>(null);
  useEffect(() => {
    const target = refocus === "change store" ? changeStoreButton.current : refocus === "zip" ? zipField.current : null;
    if (!target) return;
    target.focus();
    setRefocus(null);
  }, [refocus, status]);

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (searching) return;
    // The last search's stores answered another ZIP code, and a store that
    // could not be chosen was one of them; left up beside this search's error
    // or answer, either would read as this one's.
    setResults(null);
    action.clear();
    const trimmed = zip.trim();
    if (!/^\d{5}$/.test(trimmed)) {
      setSearchError("Enter a 5-digit ZIP code.");
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      setResults(await api.searchStores(trimmed));
    } catch (cause) {
      setSearchError(errorMessage(cause, "Could not look up stores just now."));
    } finally {
      setSearching(false);
    }
  }

  async function choose(store: Store) {
    if (await action.run(() => api.selectStore(store.location_id))) {
      setResults(null);
      setZip("");
      setRefocus("change store");
      reload();
    }
  }

  async function changeStore() {
    if (await action.run(() => api.clearStore())) {
      setResults(null);
      setRefocus("zip");
      reload();
    }
  }

  const store = status?.store ?? null;
  const labelsFirst = status !== null && !status.enabled;
  const labelsPanel = <LabelsPanel key="labels" />;
  const pricingPanels = (
    <Fragment key="pricing">
      {status && !status.enabled && (
        <Card as="section">
          <CardHeader title="Grocery pricing" />
          <EmptyState
            as="h3"
            size="sm"
            icon={<Tag aria-hidden="true" />}
            title="Pricing is switched off"
            description={
              <>
                Prices come from Kroger, which needs an API key. Set{" "}
                <code>KROGER_CLIENT_ID</code> and <code>KROGER_CLIENT_SECRET</code>, then
                restart. Everything else works without one.
              </>
            }
          />
        </Card>
      )}

      {status?.enabled && (
        <Card as="section">
          <CardHeader
            title="Grocery pricing"
            actions={
              store ? (
                <Button ref={changeStoreButton} variant="outline" size="sm" onClick={changeStore}>
                  Change store
                </Button>
              ) : undefined
            }
          />
          <div className="flex flex-col gap-3">
            {/* Choosing or changing the store failed. Here in its card, not at
                the foot of the page, where on a phone it lands out of sight. */}
            {action.error && <Alert variant="destructive" className="max-w-none">{action.error}</Alert>}

            {store ? (
              <>
                <StoreLines store={store} />
                {/* Each pick lives with its ingredient now, beside its food and
                    its staple, so this page only says where to find them. */}
                <p className="m-0 border-t border-border pt-3 text-sm text-muted-foreground">
                  Products you&rsquo;ve picked are on each ingredient&rsquo;s page, under{" "}
                  <TextLink render={<Link to="/ingredients?view=all" />}>Ingredients</TextLink>.
                </p>
              </>
            ) : (
              <>
                <p className="m-0 text-sm text-muted-foreground">
                  Prices are set store by store, so pick the one you shop at. Nothing can
                  be priced until you do.
                </p>

                {/* The field grows; the button keeps its own width beside it. */}
                <form className="flex items-end gap-2" onSubmit={search}>
                  <Field label="ZIP code" className="max-w-none flex-1">
                    <Input
                      ref={zipField}
                      inputMode="numeric"
                      placeholder="45431"
                      value={zip}
                      onChange={(e) => setZip(e.target.value)}
                    />
                  </Field>
                  {/* Busy rather than disabled: disabling the focused button
                      would drop keyboard focus to the page. */}
                  <Button type="submit" variant="primary" aria-disabled={searching || undefined}>
                    {searching ? "Searching…" : "Find stores"}
                  </Button>
                </form>

                {searchError && <Alert variant="destructive" className="max-w-none">{searchError}</Alert>}

                {results?.length === 0 && (
                  <p className="m-0 text-sm text-muted-foreground">No stores found near that ZIP code.</p>
                )}

                {results && results.length > 0 && (
                  <ul aria-label="Stores" className="m-0 list-none p-0">
                    {results.map((s) => (
                      <li
                        key={s.location_id}
                        className="flex items-center gap-4 border-t border-border py-3 last:pb-0"
                      >
                        <StoreLines store={s} />
                        <Button variant="outline" size="sm" onClick={() => choose(s)}>
                          Use this store
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        </Card>
      )}

      {status?.enabled && <CartPanel />}
    </Fragment>
  );

  return (
    <div className="max-w-xl">
      <PageHeader className="page-header" title="Settings" />

      <div className="flex flex-col gap-4">
        {loadError && (
          <LoadFailure
            what="your settings"
            message={loadError}
            onRetry={reload}
            showing={status !== null}
            // No mb-4: the column's gap spaces the notice like a card.
            className=""
          />
        )}

        {/* With pricing off, the labels are the one thing here to change, so
            they come first. Keyed, so the labels move rather than load again
            once the status says where they go. */}
        {labelsFirst ? [labelsPanel, pricingPanels] : [pricingPanels, labelsPanel]}
      </div>
    </div>
  );
}

/**
 * A store's name over its address. Both are shown exactly as Kroger returns
 * them and run long ("Kroger Marketplace - Beavercreek"), so they wrap rather
 * than being clipped, and the column can shrink beside a row's button.
 */
function StoreLines({ store }: { store: Store }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-sm font-medium wrap-anywhere">{store.name}</span>
      <span className="text-sm text-muted-foreground wrap-anywhere">{store.address}</span>
    </div>
  );
}

const meals = (n: number) => `${n} meal${n === 1 ? "" : "s"}`;

/**
 * The labels the planner puts on meals: renamed or deleted here, and made
 * from a meal's checklist in the planner.
 *
 * Deleting takes the label off every meal that has it, which nothing on the
 * screen shows, so the confirmation says how many that is.
 */
function LabelsPanel() {
  const {
    data: labels,
    error,
    reload,
  } = useLoad(useCallback(() => api.listLabels(), []));
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const action = useAction();
  // On a phone the row's buttons are icons, so a long name has the room. An
  // icon button is the default control height, so the rename form takes that
  // height too, and a row keeps its height when it opens (both are 44px on
  // touch; 36px in a narrow window with a mouse).
  const phone = useMediaQuery(below(PHONE));
  const formSize = phone ? "md" : "sm";

  // Opening a rename unmounts its Rename button, so closing it would drop
  // keyboard focus to the page. Focus goes back to that label's button, once
  // it is on screen again (after a save, once the list holds the new name).
  // Deleting a label unmounts its row, so focus goes on down the list: the
  // next label's Rename, or the previous one's after the last, or once none
  // is left, the note that says so ("empty").
  const renameButtons = useRef(new Map<number, HTMLButtonElement>());
  const emptyNote = useRef<HTMLParagraphElement>(null);
  const [refocus, setRefocus] = useState<number | "empty" | null>(null);
  useEffect(() => {
    const target =
      refocus === "empty" ? emptyNote.current : refocus === null ? undefined : renameButtons.current.get(refocus);
    if (!target) return;
    target.focus();
    setRefocus(null);
  }, [refocus, renaming, labels]);

  function closeRename(label: LabelUsage) {
    setRenaming(null);
    setRefocus(label.id);
  }

  async function rename(label: LabelUsage) {
    const name = renaming?.name.trim() ?? "";
    if (!name || name === label.name) {
      closeRename(label);
      return;
    }
    if (await action.run(() => api.renameLabel(label.id, name))) {
      closeRename(label);
      reload();
    }
  }

  async function remove(label: LabelUsage) {
    if (!window.confirm(`Delete “${label.name}”? It is on ${meals(label.meals)}.`)) return;
    if (await action.run(() => api.deleteLabel(label.id))) {
      const at = labels?.indexOf(label) ?? -1;
      const neighbour = labels?.[at + 1] ?? labels?.[at - 1];
      setRefocus(neighbour?.id ?? "empty");
      reload();
    }
  }

  return (
    <Card as="section">
      <CardHeader title="Labels" />
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm text-muted-foreground">
          Markers you put on planned meals, such as who a meal is for. Make one from a
          meal&rsquo;s ⋯ menu in the planner.
        </p>

        {error && (
          <LoadFailure
            what="your labels"
            message={error}
            onRetry={reload}
            showing={labels !== null}
            // No mb-4: the column's gap spaces the notice.
            className=""
            inCard
          />
        )}

        {action.error && <Alert variant="destructive" className="max-w-none">{action.error}</Alert>}

        {/* Focusable only from code, for when the last label is deleted; it
            takes no ring, being no control. */}
        {labels?.length === 0 && (
          <p ref={emptyNote} tabIndex={-1} className="m-0 text-sm text-muted-foreground outline-none">
            No labels yet.
          </p>
        )}

        {labels && labels.length > 0 && (
          <ul className="m-0 list-none p-0">
            {labels.map((l) => (
              <li key={l.id} className="flex items-center gap-2 border-t border-border py-2 last:pb-0">
                {renaming?.id === l.id ? (
                  <form
                    className="flex min-w-0 flex-1 items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void rename(l);
                    }}
                  >
                    {/* As tall as the Save and Cancel beside it, and as the
                        buttons of a closed row. */}
                    <Input
                      size={formSize}
                      className="min-w-0 flex-1"
                      aria-label={`New name for ${l.name}`}
                      autoFocus
                      maxLength={40}
                      value={renaming.name}
                      onChange={(e) => setRenaming({ id: l.id, name: e.target.value })}
                      onKeyDown={(e) => e.key === "Escape" && closeRename(l)}
                    />
                    <Button size={formSize} variant="primary" type="submit">
                      Save
                    </Button>
                    <Button variant="outline" size={formSize} onClick={() => closeRename(l)}>
                      Cancel
                    </Button>
                  </form>
                ) : (
                  <>
                    <span className="min-w-0 flex-1 text-sm font-medium wrap-anywhere">{l.name}</span>
                    <span className="text-sm text-muted-foreground">{meals(l.meals)}</span>
                    <Button
                      ref={(el) => {
                        if (el) renameButtons.current.set(l.id, el);
                        else renameButtons.current.delete(l.id);
                      }}
                      variant="outline"
                      size={phone ? "icon" : "sm"}
                      aria-label={`Rename ${l.name}`}
                      onClick={() => setRenaming({ id: l.id, name: l.name })}
                    >
                      {phone ? <Pencil aria-hidden="true" /> : "Rename"}
                    </Button>
                    <Button
                      variant="outline"
                      size={phone ? "icon" : "sm"}
                      aria-label={`Delete ${l.name}`}
                      onClick={() => remove(l)}
                    >
                      {phone ? <Trash2 aria-hidden="true" /> : "Delete"}
                    </Button>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

/**
 * What the app says when the browser comes back from Kroger.
 *
 * The outcome arrives as a short code in the URL rather than as a message,
 * because the backend puts it there and the shopper can see it. Turning it
 * into words is this page's job - it is the page that knows what the sign-in
 * was for.
 */
const SIGN_IN_OUTCOME: Record<string, { variant: "default" | "destructive"; text: string }> = {
  connected: {
    variant: "default",
    text: "Your Kroger account is connected. Grocery lists can now be sent to its cart.",
  },
  declined: {
    variant: "default",
    text: "Nothing was connected, so grocery lists cannot be sent to a Kroger cart yet.",
  },
  stale: {
    variant: "destructive",
    text: "That sign-in took too long, or it did not start here. Try connecting again.",
  },
  failed: {
    variant: "destructive",
    text: "Kroger could not finish the sign-in. Try again in a moment.",
  },
  unconfigured: {
    variant: "destructive",
    text: "Adding to a Kroger cart is not set up on this server.",
  },
};

/**
 * The callback address, laid out to be compared character by character.
 *
 * Kroger matches it exactly, and the differences that break it are the ones
 * that are hardest to see in running prose: a trailing slash, http for https,
 * a hostname that is nearly right. So it is a read-only field of its own, in
 * monospace: a value a caret can move through and a screen reader announces,
 * that selects whole on focus so it copies in one go. A field never wraps, so
 * no line break can be mistaken for part of the address, and its clipped end
 * reads as more to the right the way any field's does.
 */
function CallbackAddress({ uri, hint }: { uri: string; hint?: string }) {
  // Whether the tap now under way is the one focusing the field. Its mouseup
  // or touchend would place a caret, undoing the selection focus just made -
  // on iOS Safari, after focus - so that one tap's is cancelled. A later tap,
  // on the field already focused, is someone placing a caret, and keeps it.
  const focusingTap = useRef(false);

  if (!uri) return null;

  function selectAll(field: HTMLInputElement) {
    // Both: iOS Safari does not always honour select() on a read-only field.
    field.select();
    field.setSelectionRange(0, field.value.length);
  }

  function endTap(e: React.MouseEvent<HTMLInputElement> | React.TouchEvent<HTMLInputElement>) {
    // iOS fires touchend before the focus; the tap ends at its mouseup there.
    if (!focusingTap.current || document.activeElement !== e.currentTarget) return;
    focusingTap.current = false;
    e.preventDefault();
    selectAll(e.currentTarget);
  }

  return (
    <Field label="Callback address" hint={hint} className="max-w-none">
      <Input
        readOnly
        value={uri}
        className="font-mono"
        onPointerDown={(e) => {
          focusingTap.current = document.activeElement !== e.currentTarget;
        }}
        onFocus={(e) => selectAll(e.currentTarget)}
        onMouseUp={endTap}
        onTouchEnd={endTap}
        onBlur={() => {
          focusingTap.current = false;
        }}
      />
    </Field>
  );
}

/**
 * Connecting a Kroger account, so the grocery list can be ordered.
 *
 * A second, separate permission from the API key that prices the list, and
 * the page says so: reading the catalog is the app's own business, while a
 * cart belongs to a person and needs them to sign in and say yes.
 *
 * The disconnect wording is careful on purpose. It ends the connection here,
 * and Kroger keeps its own record of what the account has authorised, which
 * only the account holder can revoke. Implying otherwise would be the more
 * comfortable lie.
 *
 * A status that could not be loaded is reported in the card, as the Labels
 * card reports its own: without the card, the page would read as having no
 * cart feature at all.
 */
function CartPanel() {
  const [params, setParams] = useSearchParams();
  const { data: cart, error, reload } = useLoad(useCallback(() => api.cartStatus(), []));
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const action = useAction();

  const outcome = SIGN_IN_OUTCOME[params.get("kroger") ?? ""];
  const failure = action.error || connectError;

  function dismiss() {
    const next = new URLSearchParams(params);
    next.delete("kroger");
    setParams(next, { replace: true });
  }

  /**
   * Hand the browser over to Kroger.
   *
   * A full navigation rather than a popup or a frame: this asks for someone's
   * real store account password, and it belongs on Kroger's own origin, in an
   * address bar where it can be checked.
   *
   * `connecting` is never cleared on the way out. The page is leaving, and
   * putting the button back would make the last thing on screen before the
   * navigation look like nothing happened.
   */
  async function connect() {
    setConnecting(true);
    setConnectError(null);
    try {
      const { url } = await api.cartSignInUrl();
      window.location.assign(url);
    } catch (cause) {
      setConnectError(errorMessage(cause, "Could not start the Kroger sign-in."));
      setConnecting(false);
    }
  }

  async function disconnect() {
    if (await action.run(() => api.disconnectCart())) {
      dismiss();
      reload();
    }
  }

  if (!cart && !error) return null;

  return (
    <Card as="section">
      <CardHeader
        title="Kroger cart"
        actions={
          cart?.connected ? (
            <Button variant="outline" size="sm" onClick={disconnect}>
              Disconnect
            </Button>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-3">
        {error && (
          <LoadFailure
            what="the Kroger cart"
            message={error}
            onRetry={reload}
            showing={cart !== null}
            // No mb-4: the column's gap spaces the notice.
            className=""
            inCard
          />
        )}

        {outcome && (
          <Alert
            variant={outcome.variant}
            role="status"
            className="max-w-none"
            action={
              <Button variant="outline" size="sm" onClick={dismiss}>
                Dismiss
              </Button>
            }
          >
            {outcome.text}
          </Alert>
        )}

        {failure && <Alert variant="destructive" className="max-w-none">{failure}</Alert>}

        {cart && !cart.configured && (
          <>
            <EmptyState
              as="h3"
              size="sm"
              icon={<ShoppingCart aria-hidden="true" />}
              title="Sending to a cart is switched off"
              description={
                <>
                  Prices work, but ordering needs one more setting. Set{" "}
                  <code>KROGER_REDIRECT_URI</code> to this app&rsquo;s callback address, and
                  register the same address on your Kroger app, then restart.
                </>
              }
            />
            {/* Guessed from the address bar here, because the server has no
                value to report - that is what "not configured" means. */}
            <CallbackAddress uri={`${window.location.origin}/api/cart/callback`} />
          </>
        )}

        {cart?.configured && !cart.connected && (
          <>
            <p className="m-0 text-sm text-muted-foreground">
              Prices are read with this server&rsquo;s own API key. A cart belongs to a
              person, so ordering needs you to sign in to Kroger once and allow it. You
              will be taken to Kroger, and back here afterwards.
            </p>
            <Button variant="primary" className="self-start" onClick={connect} disabled={connecting}>
              {connecting ? "Taking you to Kroger…" : "Connect Kroger account"}
            </Button>
            {/* The one thing that goes wrong before the sign-in even starts.
                Kroger compares this against the app's registered redirect URI
                and refuses on its own page, so the browser never comes back and
                nothing here can detect it - the address can only be put where
                it is easy to check against. */}
            <CallbackAddress
              uri={cart.redirect_uri}
              hint="Kroger refuses the sign-in on its own error page unless your Kroger app has this exact address registered as a redirect URI."
            />
          </>
        )}

        {cart?.connected && (
          <div className="flex flex-col gap-1">
            <p className="m-0 text-sm font-medium">
              Connected
              {cart.connected_at && ` since ${formatWhen(new Date(cart.connected_at))}`}.
            </p>
            {cart.last_sent_at && (
              <p className="m-0 text-sm text-muted-foreground">
                A list was last sent {formatWhen(new Date(cart.last_sent_at))}.
              </p>
            )}
            <p className="m-0 text-sm text-muted-foreground">
              Disconnecting stops this app from adding anything. Kroger keeps its own
              record of what you allowed, which you can withdraw from your Kroger
              account.
            </p>
          </div>
        )}
      </div>
    </Card>
  );
}
