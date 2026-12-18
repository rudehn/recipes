/**
 * The recipe search page drawn in Tailwind and the design system.
 *
 * Every state renders no class the old stylesheet still draws, except the header's: every
 * page with a design-system header still takes its gap from `page-header`.
 * Every paragraph and list sets its own box, since preflight is off.
 * jsdom lays nothing out, so the classes that give the page its sizes stand in for a
 * browser's measurements here; the page was checked by eye in one too.
 */

import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, mockBackend } from "../test/backend";
import { recipeDraft } from "../test/fixtures";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";

const banana = recipeDraft({
  title: "One bowl banana bread",
  description: "Cheap and easy.\n\nWorth the wait.",
  instructions: "Mash\nBake",
  ingredients: [{ name: "bananas", quantity: 3, unit: null }],
});
const saved = { ...recipeDraft({ title: "Brown butter banana bread" }), saved_recipe_id: 12 };

async function search(results: unknown) {
  mockBackend({ "POST /api/import/search": results as object });
  const { user } = renderApp("/recipes/search");
  await user.type(screen.getByPlaceholderText(/what do you want to cook/i), "banana bread");
  await user.click(screen.getByRole("button", { name: "Search" }));
  return user;
}

describe("the recipe search page", () => {
  const tabs = () => screen.findAllByRole("tab");
  const bare = recipeDraft({ ingredients: [], instructions: "" });

  it.each<[string, () => Promise<unknown>, () => Promise<unknown>]>([
    [
      "the empty box",
      async () => renderApp("/recipes/search"),
      async () => screen.getByRole("button", { name: "Search" }),
    ],
    ["results", () => search([banana, saved]), tabs],
    ["a result with no photo, steps or ingredients", () => search([bare]), tabs],
    [
      "nothing found",
      () => search([]),
      () => screen.findByRole("heading", { name: /No recipes for/ }),
    ],
    [
      "a failed search",
      () => search(new HttpError(503, "Search is unavailable.")),
      () => screen.findByText("Search is unavailable."),
    ],
  ])("draws %s with only the header's old class and no browser margins", async (_n, start, reach) => {
    await start();
    await reach();

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual(["page-header"]);
    expectNoBrowserMargins(main);
  });

  it("keeps a long strip of tabs scrolling sideways rather than wrapping", async () => {
    await search([banana, saved]);

    const strip = await screen.findByRole("tablist", { name: "Search results" });
    expect(strip).toHaveClass("overflow-x-auto");
    for (const tab of screen.getAllByRole("tab")) expect(tab).toHaveClass("shrink-0", "max-w-52");
  });

  it("clamps a tab's title to two lines, so every tab stays the same height", async () => {
    await search([banana]);

    const title = (await screen.findByRole("tab")).querySelector(".line-clamp-2");
    expect(title).toHaveTextContent(banana.title);
  });

  it("stacks the photo over the text, and the two panels on a phone", async () => {
    await search([banana]);

    const title = await screen.findByRole("heading", { name: banana.title });
    const hero = title.parentElement!.parentElement!;
    expect(hero).toHaveClass("grid", "phone:grid-cols-1");
    const ingredients = screen.getByRole("heading", { name: "Ingredients" });
    const panels = ingredients.closest("section")!.parentElement!;
    expect(panels).toHaveClass("grid", "phone:grid-cols-1");
  });

  it("gives the buttons under a phone's preview banner a row of their own", async () => {
    await search([banana]);

    expect(await screen.findByRole("group", { name: "This result" })).toHaveClass(
      "phone:[&>:is(button,a)]:flex-[1_0_100%]",
    );
  });

  it("gives the result a tab panel named by its tab, which Tab does not stop at", async () => {
    await search([banana, saved]);

    const [first] = await tabs();
    const panel = screen.getByRole("tabpanel", { name: first.textContent! });
    expect(panel).toHaveAttribute("tabindex", "-1");
    expect(first).toHaveAttribute("aria-controls", panel.id);
  });

  it("draws the selected tab as a tinted, outlined card, with no bar under it", async () => {
    await search([banana, saved]);

    const [first, second] = await tabs();
    expect(first).toHaveAttribute("data-active");
    expect(first).toHaveClass("data-active:border-primary", "data-active:bg-accent");
    expect(second).not.toHaveAttribute("data-active");
    expect(screen.getByRole("tablist").querySelector(":scope > span")).toBeNull();
  });

  it("keeps each tab at least 44px tall", async () => {
    await search([banana]);

    expect(await screen.findByRole("tab")).toHaveClass("min-h-11");
  });
});
