import { Alert, Button, Dialog, cn } from "@rudehn/ui";
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useSearchParams } from "react-router-dom";

import { api, type Meal, type PlannedMeal, type RecipeSummary } from "../api";
import { LoadFailure } from "../components/LoadError";
import { COMFORTABLE } from "../components/detail/RecipeActions";
import { DayAgenda } from "../components/planner/DayAgenda";
import { LabelFilterMenu } from "../components/planner/LabelFilter";
import type { MealActions } from "../components/planner/MealControls";
import { MealSheet } from "../components/planner/MealSheet";
import { PicksPanel } from "../components/planner/PicksPanel";
import { PlaceSheet } from "../components/planner/PlaceSheet";
import { PlacingBar } from "../components/planner/PlacingBar";
import { PhoneHeader, ViewToggle, WideHeader } from "../components/planner/PlanHeader";
import { SuggestionCard } from "../components/planner/SuggestionCard";
import { WeekGrid } from "../components/planner/WeekGrid";
import {
  EVERYTHING,
  MEALS,
  byCell,
  filterFromParams,
  shownMeals,
  writeFilter,
  type Costs,
  type LabelFilter,
} from "../components/planner/plan";
import { placedDays, type CellRef, type Placing } from "../components/planner/placing";
import { useDragGuard } from "../components/planner/useDragGuard";
import { usePlannedServings } from "../components/planner/usePlannedServings";
import { usePlanWrites } from "../components/planner/usePlanWrites";
import { useWeekPicks } from "../components/planner/useWeekPicks";
import {
  openNights,
  otherMealsLine,
  pairNights,
  picksLabel,
  storeView,
  storedView,
  type View,
} from "../components/planner/week";
import { RecipePickerModal } from "../components/RecipeBits";
import { addDays, formatWeekday, fromISODate, startOfWeek, toISODate } from "../dates";
import { PHONE, WEEK_GRID, below } from "../layout";
import { useAction } from "../useAction";
import { dialogPresence, useDialogData } from "../useDialogData";
import { useLoad } from "../useLoad";
import { useLoadFor } from "../useLoadFor";
import { useMediaQuery } from "../useMediaQuery";
import { useToday } from "../useToday";

const DINNER: Meal[] = ["dinner"];

/** A week's last day, from its first. */
const endOf = (start: string) => toISODate(addDays(fromISODate(start), 6));

const loadWeek = (start: string) => api.listMealPlan(start, endOf(start));

const forSuggestion = (p: Placing | null) => p?.kind === "recipe" && p.suggestion === true;

export default function PlannerPage() {
  const today = useToday();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [picker, setPicker] = useState<CellRef | null>(null);
  // What is being put on the plan by pressing it and then a cell.
  const [placing, setPlacing] = useState<Placing | null>(null);
  // What is being dragged onto the plan, from its drag's start to its end.
  // Kept here rather than in the drag's data, which a browser lets no one
  // read until the drop, while the cells need it as soon as they are hovered.
  const [dragging, setDragging] = useState<Placing | null>(null);
  // Dinners alone, or every meal, as this device was last left.
  const [view, setView] = useState<View>(storedView);

  const days = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart],
  );
  const week = toISODate(weekStart);
  const weekEnd = endOf(week);

  // One week's meals never show under another: until this one's are in there
  // is nothing to say of it, and no night is known to be open.
  const {
    data: entries,
    setData: setEntries,
    error,
    loading,
    reload,
  } = useLoadFor(week, loadWeek);
  const loaded = entries !== null;
  // Asked once the entries are in, and again whenever they change, since
  // adding a meal changes the answer. Null for a household without pricing,
  // and a failure is not reported: a planner without a price is the
  // ordinary planner.
  const { data: cost } = useLoadFor(
    week,
    useCallback(
      async (start: string) => (entries ? api.planCost(start, endOf(start)) : null),
      [entries],
    ),
  );
  // The labels to choose from. A failed load leaves the choices empty
  // rather than the planner unusable.
  const { data: labels, reload: reloadLabels } = useLoad(
    useCallback(() => api.listLabels(), []),
  );
  // The filter lives in the URL, so a reload or a shared link keeps it. A
  // label that has since been deleted is Everything, not an empty week.
  const [searchParams, setSearchParams] = useSearchParams();
  // Until the labels are known the URL's choice stands, so a reload does not
  // flash the whole week, nor add a meal without its label.
  const filter = useMemo<LabelFilter>(() => {
    const requested = filterFromParams(searchParams);
    return labels && !labels.some((l) => l.id === requested.label) ? EVERYTHING : requested;
  }, [searchParams, labels]);
  const setFilter = (f: LabelFilter) =>
    setSearchParams((p) => writeFilter(f, new URLSearchParams(p)), { replace: true });

  const action = useAction();
  const writes = usePlanWrites({ action, filter, setEntries, reload, reloadLabels });
  const servings = usePlannedServings(action.run, writes.settle, reload);
  const { shown } = servings;
  const picks = useWeekPicks(week, entries, today);

  // The filter changes what the week shows and nothing else: the costs, the
  // open nights and the Grocery list link stay on the whole plan.
  const { cells, dimmed } = useMemo(() => {
    const visible = shownMeals(shown(entries ?? []), filter);
    return {
      cells: byCell(visible.map((v) => v.meal)),
      dimmed: new Set(visible.filter((v) => v.dimmed).map((v) => v.meal.key)),
    };
  }, [entries, shown, filter]);

  const costs = useMemo<Costs>(
    () => ({
      days: new Map(cost?.days.map((d) => [d.plan_date, d])),
      entries: new Map(cost?.entries.map((e) => [e.key, e])),
    }),
    [cost],
  );

  const open = useMemo(
    () => (entries ? openNights(days.map(toISODate), entries, today) : []),
    [days, entries, today],
  );
  const openSet = useMemo(() => new Set(open), [open]);

  /** A meal put where the Dinner view would hide it shows them all, for this visit. */
  function showSlot(meal: Meal) {
    if (meal !== "dinner") setView("all");
  }

  function chooseView(next: View) {
    setView(next);
    storeView(next);
  }

  // The suggestion on its way onto the plan, by its recipe, until the week is
  // back with it: its card is still up until then, and would add it twice.
  const [adding, setAdding] = useState<number | null>(null);
  const isWaiting = (recipeId: number) => picks.waiting.some((p) => p.recipe.id === recipeId);
  if (adding !== null && !isWaiting(adding)) setAdding(null);
  // What a second press or drop in the same moment reads.
  const addingNow = useRef(false);
  useEffect(() => {
    if (adding === null) addingNow.current = false;
  }, [adding]);

  // A suggestion being placed is let go of once another takes its place.
  if (placing?.kind === "recipe" && placing.suggestion && !isWaiting(placing.recipe.id)) {
    setPlacing(null);
  }

  /** Puts a suggestion on a cell. Answers whether it went through. */
  async function addSuggestion(cell: CellRef, recipeId: number) {
    if (addingNow.current) return false;
    addingNow.current = true;
    setAdding(recipeId);
    const ok = await writes.plan(cell, recipeId);
    if (!ok) setAdding(null);
    return ok;
  }

  /** Puts a recipe or a meal on a cell, however the two were chosen. */
  function put(cell: CellRef, p: Placing, altKey: boolean) {
    if (p.kind === "recipe" && p.suggestion) void addSuggestion(cell, p.recipe.id);
    else void writes.dropOn(cell, p, altKey);
  }

  /** Plans the recipe chosen in the picker on the cell that opened it. */
  async function addEntry(recipeId: number) {
    if (picker && (await writes.plan(picker, recipeId))) setPicker(null);
  }

  /** Puts what is being placed on the cell chosen for it, which ends placing it. */
  function place(cell: CellRef) {
    if (!placing) return;
    setPlacing(null);
    put(cell, placing, false);
  }

  /**
   * Starts or ends a drag. A drag is another way to place, so it lets go of
   * whatever was chosen to place by pressing.
   */
  function drag(next: Placing | null) {
    setDragging(next);
    if (next) setPlacing(null);
  }

  /** Puts what was dragged on the cell it was let go on, which ends the drag. */
  function drop(cell: CellRef, altKey: boolean) {
    const dropped = dragging;
    setDragging(null);
    if (dropped) put(cell, dropped, altKey);
  }

  useDragGuard(dragging, setDragging);

  // What every meal's controls can do to it. The writes report their own
  // failures, so a meal has nothing to wait for.
  const actions: MealActions = {
    labels: labels ?? [],
    onCreateLabel: writes.createLabel,
    onStepServings: servings.step,
    onChange: writes.change,
    onRemove: writes.remove,
    onRepeat: writes.repeat,
    onAddAnother: setPicker,
  };

  /*
   * Seven columns of meals beside the panel need WEEK_GRID before each title
   * has room for its words. Below that the same week is a list of days
   * instead, which reads top to bottom like the rest of the app.
   */
  const agenda = useMediaQuery(below(WEEK_GRID));

  /*
   * A phone has no room for the panel, nor for a meal's controls beside the
   * meal. The picks open in a sheet from a row of their own instead, a meal
   * opens a sheet of its controls, and each open night shows a suggestion.
   */
  const phone = useMediaQuery(below(PHONE));
  const [picksSheet, setPicksSheet] = useState(false);
  // The pick being placed from the Picks sheet, and where the last one went.
  const [toPlace, setToPlace] = useState<RecipeSummary | null>(null);
  const [placedOn, setPlacedOn] = useState<CellRef | null>(null);
  // Where something put from a sheet goes, until the week has loaded again
  // with it: a meal moved off an earlier day shortens that day, which would
  // push a day scrolled to before then up under the top bar.
  const toReveal = useRef<CellRef | null>(null);
  useEffect(() => {
    if (loading || !toReveal.current) return;
    setPlacedOn(toReveal.current);
    toReveal.current = null;
  }, [loading]);
  // The meal whose sheet is open, by key, so the sheet shows each change to
  // it as it lands, and goes once the meal does.
  const [sheetKey, setSheetKey] = useState<string | null>(null);
  const sheetMeal = useMemo(
    () =>
      phone && sheetKey !== null
        ? (shown(entries ?? []).find((e) => e.key === sheetKey) ?? null)
        : null,
    [phone, sheetKey, entries, shown],
  );

  // Each sheet keeps what it shows while it slides out.
  const mealSheet = useDialogData(sheetMeal);
  const picksDialog = useDialogData(phone && picksSheet);
  const placeSheet = useDialogData(phone && toPlace);
  const pickerDialog = useDialogData(picker);
  const picksSearch = useRef<HTMLInputElement>(null);

  /**
   * A pick chosen in the Picks sheet is placed from a sheet of its own. The
   * Picks sheet is taken down first, handing focus back to its button, so
   * the next one hands it back there too rather than to a row now gone.
   */
  function choosePick(next: Placing | null) {
    if (next?.kind !== "recipe") return;
    flushSync(() => setPicksSheet(false));
    setToPlace(next.recipe);
  }

  async function placePick(cell: CellRef) {
    if (!toPlace) return false;
    const ok = await writes.plan(cell, toPlace.id);
    if (ok) {
      setToPlace(null);
      showSlot(cell.meal);
      toReveal.current = cell;
    }
    return ok;
  }

  /** Moves or copies a meal from its sheet, and brings where it went into view. */
  async function placeMeal(meal: PlannedMeal, cell: CellRef, copy: boolean) {
    if (!(await writes.dropOn(cell, { kind: "meal", meal, copy }, false))) return;
    showSlot(cell.meal);
    toReveal.current = cell;
  }

  /** Puts a phone's suggestion on the open night showing it. */
  async function addToNight(date: string, recipeId: number) {
    const cell: CellRef = { date, meal: "dinner" };
    if (await addSuggestion(cell, recipeId)) toReveal.current = cell;
  }

  // Escape lets go of what is being placed. Not an Escape something else has
  // already answered: a meal's controls, the search's suggestions.
  useEffect(() => {
    if (!placing) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setPlacing(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [placing]);

  /** Turns to another week. A suggestion being placed was for this one's nights. */
  function turnTo(next: (from: Date) => Date) {
    setWeekStart(next);
    setPlacedOn(null);
    setPlacing((p) => (forSuggestion(p) ? null : p));
    // Why something failed there would read as about the week now shown.
    action.clear();
    picks.clearError();
  }

  const choosing = picks.turning || picks.suggesting;
  const [next] = picks.waiting;
  const card = next && open.length > 0 && (
    <SuggestionCard
      pick={next}
      note={picks.noteOf(next)}
      nights={open.length}
      placing={forSuggestion(placing)}
      adding={adding !== null}
      choosing={choosing}
      onAdd={() => {
        if (open.length === 1) void addSuggestion({ date: open[0], meal: "dinner" }, next.recipe.id);
        else
          setPlacing(
            forSuggestion(placing)
              ? null
              : { kind: "recipe", recipe: next.recipe, suggestion: true },
          );
      }}
      onAnother={() => {
        setPlacing((p) => (forSuggestion(p) ? null : p));
        void picks.turnDown(next);
      }}
      onDrag={drag}
    />
  );

  // The owner's picks and what has been placed, as the panel counts them.
  const listed = (picks.picks ?? []).filter((p) => !picks.waiting.includes(p));
  const planned = listed.filter((p) => placedDays(p.recipe.id, entries ?? []).length > 0);

  const header = {
    start: week,
    end: weekEnd,
    thisWeek: days.some((d) => toISODate(d) === today),
    cost,
    onStep: (weeks: number) => turnTo((d) => addDays(d, 7 * weeks)),
    onToday: () => turnTo(() => startOfWeek(new Date())),
  };
  const toggle = <ViewToggle view={view} onView={chooseView} />;
  const filterMenu = labels && labels.length > 0 && (
    <LabelFilterMenu labels={labels} filter={filter} onChange={setFilter} compact={phone} />
  );
  // What the Dinner view leaves out, so no meal is planned without a word.
  const note = view === "dinner" && loaded ? otherMealsLine(entries) : null;
  const filteredBy = labels?.find((l) => l.id === filter.label);
  // A folded day counts all its meals, whatever the view and the filter show.
  const perDay = new Map<string, number>();
  for (const { plan_date } of entries ?? []) {
    perDay.set(plan_date, (perDay.get(plan_date) ?? 0) + 1);
  }

  const layout = {
    days,
    today,
    loaded,
    slots: view === "dinner" ? DINNER : MEALS,
    byCell: cells,
    open: openSet,
    costs,
    dimmed,
    actions,
    onStartPlacing: (meal: PlannedMeal, copy: boolean) => setPlacing({ kind: "meal", meal, copy }),
    onDrag: drag,
    onAdd: setPicker,
    placing,
    onPlace: place,
    dragging,
    onDrop: drop,
  };

  // The wrapper is what widens the page for the panel (see .planner-page in
  // styles.css), whatever the page shows.
  return (
    <div className="planner-page font-sans tracking-normal">
      {phone ? (
        <PhoneHeader
          {...header}
          view={toggle}
          labels={filterMenu}
          filteredBy={filteredBy?.name}
          note={note}
        />
      ) : (
        <WideHeader {...header} />
      )}

      {action.error && (
        <Alert variant="destructive" className="mb-4 max-w-none phone:mt-4">
          {action.error}
        </Alert>
      )}
      {/* On a phone the nights' own buttons fail with the panel out of sight. */}
      {phone && !picksSheet && picks.actionError && (
        <Alert variant="destructive" className="mb-4 max-w-none phone:mt-4">
          {picks.actionError}
        </Alert>
      )}

      {error && (
        <LoadFailure
          what="your meal plan"
          message={error}
          onRetry={reload}
          showing={loaded}
          className="mb-4 phone:mt-4"
        />
      )}

      {!(error && !loaded) &&
        (phone ? (
          <>
            <DayAgenda
              key={week}
              {...layout}
              planned={perDay}
              onOpen={(meal) => setSheetKey(meal.key)}
              nights={{
                offers: new Map(
                  [...pairNights(open, picks.waiting)].map(([date, pick]) => [
                    date,
                    { pick, note: picks.noteOf(pick) },
                  ]),
                ),
                busy: adding !== null || choosing,
                onAdd: (date, pick) => void addToNight(date, pick.recipe.id),
                onAnother: (pick) => void picks.turnDown(pick),
                onSuggest: picks.offered && picks.toFill > 0 ? () => void picks.suggest() : null,
                suggesting: picks.suggesting,
              }}
              reveal={placedOn}
            />
            <Button
              variant="outline"
              className={cn("mt-4 w-full justify-between", COMFORTABLE)}
              aria-haspopup="dialog"
              onClick={() => setPicksSheet(true)}
            >
              {picks.picks ? picksLabel(listed.length, planned.length) : "This week's picks"}
              <ChevronRight aria-hidden="true" className="text-muted-foreground" />
            </Button>
          </>
        ) : (
          <div className="grid grid-cols-[15.5rem_minmax(0,1fr)] items-start gap-5">
            <div
              className={cn(
                "sticky top-(--legacy-topbar-clearance) overflow-y-auto",
                "max-h-[calc(100dvh-var(--legacy-topbar-clearance)-1rem)]",
                "rounded-lg border border-solid border-border bg-card p-4",
              )}
            >
              <PicksPanel
                key={week}
                picks={picks}
                meals={entries}
                placing={placing}
                onPlacing={setPlacing}
                onDrag={drag}
                suggestion={card}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {toggle}
                {note && <p className="m-0 text-sm text-muted-foreground">{note}</p>}
                {filterMenu && <div className="ml-auto">{filterMenu}</div>}
              </div>
              {agenda ? (
                <DayAgenda key={week} {...layout} planned={perDay} />
              ) : (
                <WeekGrid {...layout} />
              )}
            </div>
          </div>
        ))}

      <PlacingBar placing={placing} view={view} onCancel={() => setPlacing(null)} />

      {mealSheet.data && (
        <MealSheet
          key={mealSheet.data.key}
          {...mealSheet.dialog}
          {...actions}
          meal={mealSheet.data}
          days={days}
          cost={costs.entries.get(mealSheet.data.key)}
          onPlace={placeMeal}
          onClose={() => setSheetKey(null)}
        />
      )}

      {picksDialog.data && (
        <Dialog
          title="Picks"
          // One height while its search narrows, rather than jumping about
          // with every letter.
          className="h-[min(88vh,640px)] font-sans tracking-normal [&>[data-slot=dialog-body]]:flex-1"
          {...dialogPresence(picksDialog.dialog)}
          initialFocus={picksSearch}
          onOpenChange={(opened) => {
            if (!opened) setPicksSheet(false);
          }}
        >
          <PicksPanel
            picks={picks}
            meals={entries}
            placing={null}
            onPlacing={choosePick}
            searchRef={picksSearch}
          />
        </Dialog>
      )}

      {placeSheet.data && (
        <PlaceSheet
          key={placeSheet.data.id}
          {...placeSheet.dialog}
          recipe={placeSheet.data}
          days={days}
          error={action.error}
          onPlace={placePick}
          onClose={() => setToPlace(null)}
        />
      )}

      {pickerDialog.data && (
        <RecipePickerModal
          {...pickerDialog.dialog}
          title={`Add to ${formatWeekday(fromISODate(pickerDialog.data.date))} ${pickerDialog.data.meal}`}
          onPick={(r) => addEntry(r.id)}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
}
