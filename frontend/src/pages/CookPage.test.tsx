import { act, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ringAlarm } from "../alarm";
import { PHONE } from "../layout";
import { HttpError, mockBackend } from "../test/backend";
import { recipe } from "../test/fixtures";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

vi.mock("../alarm", () => ({ primeAlarm: vi.fn(), ringAlarm: vi.fn() }));

const eggs = recipe({
  id: 11,
  title: "Deviled Eggs",
  servings: 6,
  instructions: [
    "Add the cold eggs to a saucepot and cover with water.",
    "Bring to a boil, then leave the pot covered for about 12 minutes.",
    "Chill the eggs in ice water for 5 minutes.",
  ].join("\n"),
  ingredients: [
    { id: 1, name: "large eggs", quantity: 6, unit: null },
    { id: 2, name: "mayonnaise", quantity: 0.25, unit: "cup" },
    { id: 3, name: "salt", quantity: null, unit: null },
  ],
});

function backend(r = eggs) {
  return mockBackend({ "GET /api/recipes/:id": r });
}

const stepHeading = () => screen.getByRole("heading", { level: 2, name: /^Step/ });

async function cook(route = "/recipes/11/cook") {
  const view = renderApp(route);
  await screen.findByRole("heading", { name: "Deviled Eggs" });
  return view;
}

/** Put a Screen Wake Lock API on the navigator, answering with `sentinel`. */
function giveWakeLock() {
  const sentinel = Object.assign(new EventTarget(), { release: vi.fn(async () => {}) });
  const request = vi.fn(async () => sentinel);
  Object.defineProperty(navigator, "wakeLock", { value: { request }, configurable: true });
  return { request, sentinel };
}

afterEach(() => {
  delete (navigator as { wakeLock?: unknown }).wakeLock;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(ringAlarm).mockClear();
});

describe("CookPage", () => {
  it("opens on the first step, outside the app's navigation", async () => {
    backend();
    await cook();

    expect(stepHeading()).toHaveTextContent("Step 1 of 3");
    expect(screen.getByText("Add the cold eggs to a saucepot and cover with water.")).toBeVisible();
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    expect(screen.getByRole("button", { name: /Back/ })).toBeDisabled();
  });

  it("lists the ingredients as a checklist, without the amounts in the steps", async () => {
    backend();
    await cook();

    const list = screen.getByRole("region", { name: "Ingredients" });
    expect(within(list).getAllByRole("checkbox")).toHaveLength(3);
    expect(within(list).getByText("¼ cup")).toBeInTheDocument();
  });

  it("does not tick the ingredient when the note is opened", async () => {
    backend({
      ...eggs,
      ingredients: [
        { id: 2, name: "mayonnaise", quantity: 0.25, unit: "cup", key: "mayonnaise", note: "Light mayo works." },
      ],
    });
    const { user } = await cook();

    await user.click(screen.getByRole("button", { name: "Note about mayonnaise" }));

    expect(screen.getByRole("note")).toHaveTextContent("Light mayo works.");
    expect(screen.getByRole("checkbox")).not.toBeChecked();

    // Reading the open note is not ticking the line either.
    await user.click(screen.getByText("Light mayo works."));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
  });

  it("names each box by its amount and line, and ticks it from either", async () => {
    backend({
      ...eggs,
      ingredients: [
        { id: 2, name: "mayonnaise", quantity: 0.25, unit: "cup", key: "mayonnaise", note: "Light mayo works." },
        { id: 3, name: "salt, to taste", quantity: null, unit: null, key: "salt" },
      ],
    });
    const { user } = await cook();

    const mayo = screen.getByRole("checkbox", { name: "¼ cup mayonnaise" });
    // No amount is shown as a dash, which is not read out.
    const salt = screen.getByRole("checkbox", { name: "salt, to taste" });
    await user.click(screen.getByText("mayonnaise"));
    expect(mayo).toBeChecked();
    await user.click(screen.getByText("¼ cup"));
    expect(mayo).not.toBeChecked();
    expect(salt).not.toBeChecked();
    // Anywhere else on the row counts too, as a wide target for a hand in a hurry.
    await user.click(screen.getByText("salt, to taste").closest("li")!);
    expect(salt).toBeChecked();
  });

  it("moves through the steps and finishes back on the recipe", async () => {
    backend();
    const { user } = await cook();

    await user.click(screen.getByRole("button", { name: /Next step/ }));
    expect(stepHeading()).toHaveTextContent("Step 2 of 3");
    await user.click(screen.getByRole("button", { name: /Next step/ }));
    expect(stepHeading()).toHaveTextContent("Step 3 of 3");
    await user.click(screen.getByRole("button", { name: /Back/ }));
    expect(stepHeading()).toHaveTextContent("Step 2 of 3");
    await user.click(screen.getByRole("button", { name: "Go to step 3" }));

    await user.click(screen.getByRole("button", { name: "Finish" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Deviled Eggs" })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Sections" })).toBeInTheDocument();
    expect(localStorage.getItem("rude-food:cook:11")).toBeNull();
  });

  it("follows the arrow keys", async () => {
    backend();
    const { user } = await cook();

    await user.keyboard("{ArrowRight}{ArrowRight}{ArrowRight}");
    expect(stepHeading()).toHaveTextContent("Step 3 of 3");
    await user.keyboard("{ArrowLeft}");
    expect(stepHeading()).toHaveTextContent("Step 2 of 3");
  });

  it("keeps the step and the ticks through a relaunch, and says so", async () => {
    backend();
    const first = await cook();
    await first.user.click(screen.getByRole("checkbox", { name: /large eggs/ }));
    await first.user.click(screen.getByRole("button", { name: /Next step/ }));
    first.unmount();

    const { user } = await cook();
    expect(stepHeading()).toHaveTextContent("Step 2 of 3");
    expect(screen.getByRole("checkbox", { name: /large eggs/ })).toBeChecked();
    expect(screen.getByText(/Picked up where you left off/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Start over" }));
    expect(stepHeading()).toHaveTextContent("Step 1 of 3");
    expect(screen.getByRole("checkbox", { name: /large eggs/ })).not.toBeChecked();
    expect(screen.queryByText(/Picked up where you left off/)).toBeNull();
  });

  it("forgets progress from a day ago", async () => {
    localStorage.setItem(
      "rude-food:cook:11",
      JSON.stringify({ step: 2, checked: [1], timers: [], savedAt: Date.now() - 24 * 3600_000 }),
    );
    backend();
    await cook();

    expect(stepHeading()).toHaveTextContent("Step 1 of 3");
    expect(screen.queryByText(/Picked up where you left off/)).toBeNull();
  });

  it("lands on the last step when the recipe has since lost some", async () => {
    localStorage.setItem(
      "rude-food:cook:11",
      JSON.stringify({ step: 7, checked: [], timers: [], savedAt: Date.now() }),
    );
    backend();
    await cook();

    expect(stepHeading()).toHaveTextContent("Step 3 of 3");
  });

  it("scales the amounts to the servings the recipe page was showing", async () => {
    backend();
    await cook("/recipes/11/cook?servings=12");

    const list = screen.getByRole("region", { name: /Ingredients/ });
    expect(within(list).getByText("0 of 3 ready · serves 12")).toBeVisible();
    expect(within(list).getByText("½ cup")).toBeInTheDocument();
    expect(within(list).getByText("12")).toBeInTheDocument();
  });

  describe("timers", () => {
    beforeEach(() => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
    });

    it("can be set by hand on a step that gives no time, and ring the same", async () => {
      backend();
      const { user } = await cook();
      expect(screen.queryByRole("button", { name: /^Start a .* timer$/ })).toBeNull();
      expect(screen.getByText(/This step gives no time/)).toBeVisible();

      await user.click(screen.getByRole("button", { name: "Set a timer" }));
      await user.click(screen.getByRole("button", { name: "A minute more" }));
      await user.click(screen.getByRole("button", { name: "Start" }));
      const tray = screen.getByRole("region", { name: "Timers" });
      expect(within(tray).getByRole("button", { name: /^Step 1, 6 min\./ })).toHaveTextContent("Step 1 · 6 min");
      expect(within(tray).getByText("6:00")).toBeVisible();

      await act(async () => {
        vi.advanceTimersByTime(6 * 60_000);
      });
      expect(within(tray).getByRole("alert")).toHaveTextContent("Done");
      expect(ringAlarm).toHaveBeenCalled();
    });

    it("are not started by hand from an empty minutes field", async () => {
      backend();
      const { user } = await cook();
      await user.click(screen.getByRole("button", { name: "Set a timer" }));
      await user.clear(screen.getByRole("textbox", { name: "Minutes" }));
      expect(screen.getByRole("button", { name: "Start" })).toBeDisabled();
    });

    it("are not offered by hand on a step that gives a time", async () => {
      backend();
      const { user } = await cook();
      await user.click(screen.getByRole("button", { name: /Next step/ }));
      expect(screen.getByRole("button", { name: "Start a 12 minutes timer" })).toBeVisible();
      expect(screen.queryByRole("button", { name: "Set a timer" })).toBeNull();
    });

    it("start from the time written in the step, and ring when done", async () => {
      backend();
      const { user } = await cook();
      await user.click(screen.getByRole("button", { name: /Next step/ }));

      await user.click(screen.getByRole("button", { name: "Start a 12 minutes timer" }));
      const tray = screen.getByRole("region", { name: "Timers" });
      expect(within(tray).getByRole("button", { name: /^Step 2, 12 minutes\./ })).toHaveTextContent("Step 2 · 12 minutes");
      expect(within(tray).getByText("12:00")).toBeVisible();

      await act(async () => {
        vi.advanceTimersByTime(5 * 60_000);
      });
      expect(within(tray).getByText("7:00")).toBeVisible();
      expect(ringAlarm).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(7 * 60_000);
      });
      expect(within(tray).getByRole("alert")).toHaveTextContent("Done");
      expect(ringAlarm).toHaveBeenCalled();

      await user.click(within(tray).getByRole("button", { name: "Dismiss the 12 minutes timer" }));
      expect(screen.queryByRole("region", { name: "Timers" })).toBeNull();
    });

    it("stop ringing after a minute, but stay until dismissed", async () => {
      backend();
      const { user } = await cook();
      await user.click(screen.getByRole("button", { name: /Next step/ }));
      await user.click(screen.getByRole("button", { name: "Start a 12 minutes timer" }));

      await act(async () => {
        vi.advanceTimersByTime(12 * 60_000 + 60_500);
      });
      vi.mocked(ringAlarm).mockClear();
      await act(async () => {
        vi.advanceTimersByTime(10_000);
      });

      expect(ringAlarm).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent("Done");
    });

    it("take another minute", async () => {
      backend();
      const { user } = await cook();
      await user.click(screen.getByRole("button", { name: /Next step/ }));
      await user.click(screen.getByRole("button", { name: /Next step/ }));
      await user.click(screen.getByRole("button", { name: "Start a 5 minutes timer" }));
      const tray = screen.getByRole("region", { name: "Timers" });

      await user.click(within(tray).getByRole("button", { name: "+1 min" }));
      expect(within(tray).getByText("6:00")).toBeVisible();
    });

    it("keep counting through a relaunch", async () => {
      backend();
      const first = await cook();
      await first.user.click(screen.getByRole("button", { name: /Next step/ }));
      await first.user.click(screen.getByRole("button", { name: "Start a 12 minutes timer" }));
      first.unmount();

      await act(async () => {
        vi.advanceTimersByTime(2 * 60_000);
      });
      await cook();

      const tray = screen.getByRole("region", { name: "Timers" });
      expect(within(tray).getByText("10:00")).toBeVisible();
      // Running, so the step offers the countdown rather than a second timer.
      expect(screen.queryByRole("button", { name: "Start a 12 minutes timer" })).toBeNull();
    });

    it("ask before leaving cook mode while one runs", async () => {
      backend();
      const { user } = await cook();
      await user.click(screen.getByRole("button", { name: /Next step/ }));
      await user.click(screen.getByRole("button", { name: "Start a 12 minutes timer" }));

      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      await user.click(screen.getByRole("link", { name: /Exit/ }));
      expect(confirm).toHaveBeenCalled();
      expect(stepHeading()).toHaveTextContent("Step 2 of 3");

      confirm.mockReturnValue(true);
      await user.click(screen.getByRole("link", { name: /Exit/ }));
      expect(await screen.findByRole("navigation", { name: "Sections" })).toBeInTheDocument();
    });
  });

  describe("the screen", () => {
    it("is held on, and says so", async () => {
      const { request } = giveWakeLock();
      backend();
      await cook();

      expect(request).toHaveBeenCalledWith("screen");
      expect(await screen.findByText("Screen stays on")).toBeVisible();
    });

    it("is let go on leaving", async () => {
      const { sentinel } = giveWakeLock();
      backend();
      const { unmount } = await cook();
      await screen.findByText("Screen stays on");

      unmount();
      expect(sentinel.release).toHaveBeenCalled();
    });

    it("may sleep where the browser cannot hold it", async () => {
      backend();
      await cook();

      expect(screen.getByText("Screen may sleep")).toBeVisible();
    });
  });

  describe("on a phone", () => {
    beforeEach(() => setViewportWidth(PHONE - 330));

    it("shows the step or the ingredients, one at a time", async () => {
      backend();
      const { user } = await cook();

      expect(stepHeading()).toBeVisible();
      expect(screen.queryByRole("checkbox")).toBeNull();

      await user.click(screen.getByRole("tab", { name: /Ingredients/ }));
      expect(screen.getAllByRole("checkbox")).toHaveLength(3);
      expect(screen.queryByRole("heading", { name: /^Step/ })).toBeNull();

      await user.click(screen.getByRole("checkbox", { name: /large eggs/ }));
      expect(screen.getByRole("tab", { name: /Ingredients/ })).toHaveTextContent("1 of 3 ready");

      // Next is still under the thumb, and goes back to the steps.
      await user.click(screen.getByRole("button", { name: /Next step/ }));
      expect(stepHeading()).toHaveTextContent("Step 2 of 3");
    });
  });

  it("names the ingredients a step uses, with their amounts for the servings cooked", async () => {
    backend(
      recipe({
        ...eggs,
        ingredients: eggs.ingredients.map((i) => ({ ...i, key: i.name.replace("large ", "").replace(/s$/, "") })),
      }),
    );
    const { user } = await cook("/recipes/11/cook?servings=12");
    const named = () => within(screen.getByRole("region", { name: "In this step" })).getAllByRole("listitem");
    expect(named().map((li) => li.textContent)).toEqual(["12large eggs"]);

    await user.click(screen.getByRole("button", { name: /Next step/ }));
    expect(screen.queryByRole("region", { name: "In this step" })).toBeNull();
  });

  it("reads at the comfortable density on every device", async () => {
    // Read from arm's length with flour on the hands, so its controls are the
    // roomy ones whatever the screen.
    backend();
    const { unmount } = await cook();
    expect(screen.getByRole("button", { name: /Next step/ }).closest("[data-density]")).toHaveAttribute(
      "data-density",
      "comfortable",
    );
    unmount();

    mockBackend({ "GET /api/recipes/:id": new HttpError(500, "boom") });
    renderApp("/recipes/11/cook");
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(retry.closest("[data-density]")).toHaveAttribute("data-density", "comfortable");
  });

  it("says a recipe with no steps has none", async () => {
    backend(recipe({ ...eggs, instructions: "" }));
    await cook();

    expect(screen.getByText(/This recipe has no steps yet/)).toBeVisible();
    expect(screen.getByRole("button", { name: "Finish" })).toBeEnabled();
  });
});
