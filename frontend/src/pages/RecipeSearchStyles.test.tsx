/**
 * The recipe search page drawn in Tailwind and the design system.
 *
 * Every state renders no class the old stylesheet still draws but the shared
 * header's gap, which every page with a design-system header still takes from
 * it, and sets its
 * own box on every paragraph and list, since preflight is off. jsdom lays
 * nothing out, so the classes that give the page its sizes stand in for a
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
  it.each<[string, () => Promise<unknown>, () => Promise<unknown>]>([
    ["the empty box", async () => renderApp("/recipes/search"), async () => screen.getByRole("button", { name: "Search" })],
    ["results", () => search([banana, saved]), () => screen.findAllByRole("tab")],
    ["a result with no photo, steps or ingredients", () => search([recipeDraft({ ingredients: [], instructions: "" })]), () => screen.findAllByRole("tab")],
    ["nothing found", () => search([]), () => screen.findByRole("heading", { name: /No recipes for/ })],
    ["a failed search", () => search(new HttpError(503, "Search is unavailable.")), () => screen.findByText("Search is unavailable.")],
  ])("draws %s with only the header's old class and no browser margins", async (_name, start, reach) => {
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

    const hero = (await screen.findByRole("heading", { name: banana.title })).parentElement!.parentElement!;
    expect(hero).toHaveClass("grid", "phone:grid-cols-1");
    const panels = screen.getByRole("heading", { name: "Ingredients" }).closest("section")!.parentElement!;
    expect(panels).toHaveClass("grid", "phone:grid-cols-1");
  });

  it("gives the buttons under a phone's preview banner a row of their own", async () => {
    await search([banana]);

    expect(await screen.findByRole("group", { name: "This result" })).toHaveClass(
      "phone:[&>:is(button,a)]:flex-[1_0_100%]",
    );
  });
});
