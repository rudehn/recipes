import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  PageHeader,
  Tab,
  Tabs,
  TabsList,
  TabsPanel,
} from "@rudehn/ui";
import { SearchX, Soup } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { api, type RecipeDraft } from "../api";
import { DescriptionParagraphs } from "../components/RecipeBits";
import { formatQuantity } from "../quantity";
import { useScrollEdges } from "../useScrollEdges";
import { PAGE_HEADER } from "../components/shell/styles";

function totalMinutes(draft: RecipeDraft): number | null {
  const total = (draft.prep_minutes ?? 0) + (draft.cook_minutes ?? 0);
  return total > 0 ? total : null;
}

/** Compact stat used to compare drafts at a glance, before reading either. */
function CompareStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <span className="text-2xl leading-tight font-semibold text-foreground">{value}</span>
      <span className="text-xs tracking-wide text-muted-foreground uppercase">{label}</span>
    </div>
  );
}

/** The result's photo, or the plate that stands in for one, in the same 4:3 box either way. */
function ResultPhoto({ url, title }: { url: string | null; title: string }) {
  const box = "block aspect-4/3 w-full rounded-xl bg-muted shadow-md phone:aspect-video";
  if (url) return <img className={`${box} object-cover`} src={url} alt={title} />;
  // An illustration standing in for a photo, not text: sized to the box
  // rather than to the type scale.
  return (
    <div className={`${box} grid place-items-center text-4xl select-none`} aria-hidden="true">
      🍽️
    </div>
  );
}

/**
 * What can be done with the result on show.
 *
 * Already saved, the saved copy is what to open: it is the one carrying this
 * household's edits. Using the page again stays on offer, since a second copy
 * to change is a fair thing to want, but no longer as the button the eye
 * lands on.
 */
function ResultActions({ savedId, onUse }: { savedId: number | null; onUse: () => void }) {
  if (savedId === null) {
    return (
      <Button variant="primary" onClick={onUse}>
        Use this recipe
      </Button>
    );
  }
  return (
    <>
      <Button variant="primary" render={<Link to={`/recipes/${savedId}`} />}>
        Open saved recipe
      </Button>
      <Button variant="outline" onClick={onUse}>
        Use this recipe
      </Button>
    </>
  );
}

/**
 * The fade over one end of the tabs' strip, there only while that end has more past it.
 * Its `bottom-2.5` is the strip's `pb-2.5`, so the fade stops at the cards' foot.
 */
function FadeEdge({ side, show }: { side: "left" | "right"; show: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute top-0 bottom-2.5 z-10 w-10 transition-opacity duration-(--duration-base) ${
        side === "left" ? "left-0 bg-linear-to-r" : "right-0 bg-linear-to-l"
      } from-background to-transparent ${show ? "opacity-100" : "opacity-0"}`}
    />
  );
}

export default function RecipeSearchPage() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [drafts, setDrafts] = useState<RecipeDraft[] | null>(null);
  // The query these results came from, so editing the box mid-read does not
  // rewrite the message describing them.
  const [searched, setSearched] = useState("");
  const [active, setActive] = useState(0);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { ref: tabsRef, edges, measure } = useScrollEdges(drafts);

  async function handleSearch() {
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    setError(null);
    setDrafts(null);
    try {
      const results = await api.searchRecipes(q);
      setDrafts(results);
      setSearched(q);
      setActive(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Search failed.");
    } finally {
      setSearching(false);
    }
  }

  // Nothing is saved until the form is submitted; this just prefills it.
  function pickDraft(draft: RecipeDraft) {
    navigate("/recipes/new", { state: { draft } });
  }

  const current = drafts?.[active];
  // The recipe in the box imported from this same page, if any.
  const savedId = current?.saved_recipe_id ?? null;
  const steps = current
    ? current.instructions.split("\n").map((s) => s.trim()).filter(Boolean)
    : [];

  return (
    <>
      <PageHeader
        className={PAGE_HEADER}
        title="Find a recipe"
        actions={
          <Button variant="outline" render={<Link to="/recipes" />}>
            Back to recipes
          </Button>
        }
      />

      <div className="mb-6 flex max-w-190 flex-col gap-2 rounded-lg border border-dashed border-border bg-card px-5 py-4">
        <div className="flex gap-2.5 phone:flex-wrap">
          <Input
            autoFocus
            className="flex-1 phone:basis-full"
            aria-label="What do you want to cook?"
            placeholder="What do you want to cook? e.g. banana bread"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleSearch();
              }
            }}
          />
          <Button
            variant="primary"
            className="phone:flex-1"
            onClick={() => void handleSearch()}
            disabled={searching || query.trim().length < 2}
          >
            {searching ? "Searching…" : "Search"}
          </Button>
        </div>
        <p className="m-0 text-sm text-muted-foreground">
          Searches a handful of trusted cooking sites and pulls in each recipe so
          you can compare them side by side. Nothing is saved until you pick one.
        </p>
        {error && <Alert variant="destructive" className="max-w-none">{error}</Alert>}
      </div>

      {searching && (
        <EmptyState
          icon={<Soup aria-hidden="true" />}
          title="Gathering recipes…"
          description="Reading a few cooking sites at once."
        />
      )}

      {drafts && drafts.length > 0 && current && (
        <Tabs value={String(active)} onValueChange={(value) => setActive(Number(value))}>
          <div className="mb-5 border-b border-border">
            <p className="m-0 mb-2 text-sm text-muted-foreground">
              {drafts.length} recipes found - pick one to compare
            </p>
            {/* Fades mark tabs scrolled out of view, so a long strip does not
                just look clipped. Each side shows only when there is more
                there; see useScrollEdges. */}
            <div className="relative">
              <FadeEdge side="left" show={edges.left} />
              <FadeEdge side="right" show={edges.right} />
              {/* A strip that scrolls, so on a phone the tabs do not wrap
                  into a wall that pushes the recipe off the screen. The
                  design system's bar under the selected tab is left out:
                  the selected card is tinted and outlined instead. The
                  padding under the cards is what FadeEdge's bottom stops
                  short by, so the fades cover the cards and not the gap. */}
              <TabsList
                aria-label="Search results"
                indicator={false}
                ref={tabsRef}
                onScroll={measure}
                className="gap-2 overflow-x-auto border-b-0 pb-2.5 [scrollbar-width:thin] motion-safe:scroll-smooth"
              >
                {drafts.map((draft, i) => (
                  <Tab
                    // Every result is read from a page, so this is its link;
                    // the type allows none only because pasted text has none.
                    key={draft.source_url ?? i}
                    value={String(i)}
                    className="group flex min-h-11 h-auto max-w-52 shrink-0 flex-col items-start gap-0.5 rounded-sm border border-border bg-card px-3 py-2.5 text-left hover:bg-muted data-active:border-primary data-active:bg-accent"
                  >
                    <span className="text-xs tracking-wide text-muted-foreground uppercase group-data-active:text-primary-text">
                      {draft.source_label}
                    </span>
                    <span className="line-clamp-2 text-control leading-snug font-normal text-foreground">
                      {draft.title}
                    </span>
                    {draft.saved_recipe_id !== null && (
                      // On a line of its own, pinned to the foot of the tab, so
                      // the marks of a strip of tabs line up.
                      <span className="mt-auto flex pt-1.5">
                        <Badge variant="success">In your box</Badge>
                      </span>
                    )}
                  </Tab>
                ))}
              </TabsList>
            </div>
          </div>

          {/* Out of the Tab order: the result's own links and buttons are
              what Tab should reach, not a focus ring around all of it. */}
          <TabsPanel value={String(active)} tabIndex={-1} className="pt-0">
            <div
              role="group"
              aria-label="This result"
              className="mb-6 flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-border bg-card px-4 py-3 text-foreground phone:[&>:is(button,a)]:flex-[1_0_100%]"
            >
              {savedId !== null ? (
                <Badge variant="success">Already in your box</Badge>
              ) : (
                <Badge variant="info">Preview</Badge>
              )}
              <span>
                From{" "}
                {current.source_url ? (
                  <a
                    className="text-primary-text underline"
                    href={current.source_url}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {current.source_label}
                  </a>
                ) : (
                  current.source_label
                )}
                .{savedId === null && " Not saved yet."}
              </span>
              {/* Pushes the actions to the trailing edge; on a phone they
                  take a row of their own instead. */}
              <span className="flex-1 phone:hidden" />
              <ResultActions savedId={savedId} onUse={() => pickDraft(current)} />
            </div>

            <div className="mb-8 grid grid-cols-[minmax(--spacing(70),--spacing(105))_1fr] items-start gap-8 phone:mb-6 phone:grid-cols-1 phone:gap-4">
              <ResultPhoto url={current.image_url} title={current.title} />
              <div>
                <h2 className="m-0 mb-3 font-sans text-xl font-semibold tracking-tight text-foreground">
                  {current.title}
                </h2>
                <DescriptionParagraphs
                  className="m-0 whitespace-pre-line [&+p]:mt-3"
                  text={current.description}
                />
                <div className="mt-4 flex flex-wrap gap-6 phone:gap-5">
                  <CompareStat label="ingredients" value={String(current.ingredients.length)} />
                  <CompareStat label="steps" value={String(steps.length)} />
                  <CompareStat
                    label="total time"
                    value={totalMinutes(current) ? `${totalMinutes(current)} min` : "-"}
                  />
                  <CompareStat
                    label="serves"
                    value={current.servings != null ? String(current.servings) : "-"}
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-[minmax(--spacing(65),--spacing(85))_1fr] items-start gap-8 phone:grid-cols-1 phone:gap-4">
              <Card as="section">
                <CardHeader title="Ingredients" />
                {/* Amounts and names are two columns shared by every row, the
                    amount column as wide as the widest amount, so "½ teaspoon"
                    neither runs into its name nor pushes it out of line. */}
                <ul
                  aria-label="Ingredients"
                  className="m-0 grid list-none grid-cols-[minmax(--spacing(16),max-content)_minmax(0,1fr)] gap-x-2.5 p-0"
                >
                  {current.ingredients.map((ing, i) => (
                    <li
                      key={i}
                      className="col-span-full grid grid-cols-subgrid gap-x-2.5 border-0 border-b border-dashed border-border py-2 last:border-b-0"
                    >
                      <span className="font-bold whitespace-nowrap text-primary-text">
                        {formatQuantity(ing.quantity, ing.unit)}
                      </span>
                      <span>{ing.name}</span>
                    </li>
                  ))}
                  {current.ingredients.length === 0 && (
                    <li className="col-span-full text-muted-foreground">No ingredients listed.</li>
                  )}
                </ul>
              </Card>
              <Card as="section">
                <CardHeader title="Instructions" />
                <ol aria-label="Instructions" className="m-0 list-none p-0 [counter-reset:step]">
                  {steps.map((step, i) => (
                    <li
                      key={i}
                      className="flex gap-4 py-2.5 [counter-increment:step] before:grid before:size-7 before:flex-none before:place-items-center before:rounded-full before:bg-accent before:text-sm before:font-bold before:text-primary-text before:content-[counter(step)] phone:gap-3"
                    >
                      {step}
                    </li>
                  ))}
                </ol>
                {steps.length === 0 && (
                  <p className="m-0 text-muted-foreground">No instructions found.</p>
                )}
              </Card>
            </div>

            <div className="mt-6 flex items-center gap-3 phone:[&>:is(button,a)]:flex-1">
              <ResultActions savedId={savedId} onUse={() => pickDraft(current)} />
              {savedId === null && (
                <span className="text-sm text-muted-foreground">
                  You can edit everything before saving.
                </span>
              )}
            </div>
          </TabsPanel>
        </Tabs>
      )}

      {drafts && drafts.length === 0 && (
        <EmptyState
          icon={<SearchX aria-hidden="true" />}
          title={`No recipes for “${searched}”`}
          description={
            <>
              Try the dish name on its own, or{" "}
              <Link to="/recipes/new">write the recipe yourself</Link>.
            </>
          }
        />
      )}
    </>
  );
}
