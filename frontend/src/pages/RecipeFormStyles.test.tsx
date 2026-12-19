/**
 * The recipe form drawn in Tailwind and the design system, part by part.
 *
 * Each state renders no class the old stylesheet still draws, and sets its
 * own box on every paragraph and list, since preflight is off. jsdom lays
 * nothing out, so the classes that give the sizes stand in for a browser's
 * measurements here; the page was checked by eye in one too.
 *
 * The import box is the part checked so far. The box itself is the root
 * `oldClassesIn` leaves out, so what is checked is a copy of it in a wrapper.
 */

import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { HttpError, mockBackend, type Routes } from "../test/backend";
import { pastedRecipeDraft, recipeDraft } from "../test/fixtures";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";

function formBackend(routes: Routes) {
  return mockBackend({ "GET /api/recipes/tags": [], ...routes });
}

/**
 * The box a draft is read into, found by what it says, wrapped so the box itself is
 * checked too.
 */
function importBox(): HTMLElement {
  const inside =
    screen.queryByRole("group", { name: "Import a recipe" }) ?? screen.queryByText(/Prefilled from/);
  const box = inside?.parentElement;
  expect(box, "no import box on the page").toBeTruthy();
  const wrapper = document.createElement("div");
  wrapper.append(box!.cloneNode(true));
  return wrapper;
}

const LINK = "https://www.budgetbytes.com/banana-bread/";
const saved = recipeDraft({ title: "Banana bread", source_url: LINK, saved_recipe_id: 12 });

describe("the recipe form's import box", () => {
  it.each<[string, () => Promise<unknown>]>([
    [
      "link mode",
      async () => {
        formBackend({});
        renderApp("/recipes/new");
      },
    ],
    [
      "text mode",
      async () => {
        formBackend({});
        const { user } = renderApp("/recipes/new");
        await user.click(screen.getByRole("button", { name: "From text" }));
      },
    ],
    [
      "a failed import",
      async () => {
        formBackend({ "POST /api/import/recipe": new HttpError(422, "No recipe found on that page.") });
        const { user } = renderApp("/recipes/new");
        await user.type(screen.getByLabelText("Recipe link"), LINK);
        await user.click(screen.getByRole("button", { name: "Import" }));
        await screen.findByText("No recipe found on that page.");
      },
    ],
    [
      "text with parts missing",
      async () => {
        formBackend({
          "POST /api/import/text": pastedRecipeDraft({ title: "", missing: ["title"] }),
        });
        const { user } = renderApp("/recipes/new?import=text");
        await user.click(screen.getByLabelText("Recipe text"));
        await user.paste("1 egg\nFry it.");
        await user.click(screen.getByRole("button", { name: "Read recipe" }));
        await screen.findByText(/Couldn't find a title/);
      },
    ],
    [
      "an already saved recipe",
      async () => {
        formBackend({ "POST /api/import/recipe": saved });
        const { user } = renderApp("/recipes/new");
        await user.type(screen.getByLabelText("Recipe link"), LINK);
        await user.click(screen.getByRole("button", { name: "Import" }));
        await screen.findByText(/Already in your box/);
      },
    ],
    [
      "a draft picked from search",
      async () => {
        formBackend({});
        renderApp({
          pathname: "/recipes/new",
          state: { draft: { ...saved, source_label: "Budget Bytes" } },
        });
        await screen.findByText(/Prefilled from/);
      },
    ],
  ])("draws %s with no old class and no browser margins", async (_name, reach) => {
    await reach();

    const box = importBox();
    expect(oldClassesIn(box)).toEqual([]);
    expectNoBrowserMargins(box);
  });

  it("is one dashed card the width of the form, with a gap below", () => {
    formBackend({});
    renderApp("/recipes/new");

    expect(importBox().firstElementChild).toHaveClass(
      "bg-card",
      "border-dashed",
      "border-input",
      "rounded-lg",
      "max-w-190",
      "mb-6",
    );
  });

  it("hugs the switcher's options, and fills the row with equal shares on a phone", () => {
    formBackend({});
    renderApp("/recipes/new");

    const switcher = screen.getByRole("group", { name: "Import a recipe" });
    expect(switcher).toHaveClass("self-start", "phone:self-stretch", "phone:*:flex-1");
  });

  it("keeps Import beside the link, and drops it to a full row on a phone", () => {
    formBackend({});
    renderApp("/recipes/new");

    const link = screen.getByLabelText("Recipe link");
    // min-w-0 lets the field shrink in its row instead of scrolling the page sideways.
    expect(link).toHaveClass("min-w-0", "flex-1", "phone:flex-[1_0_100%]");
    expect(link.parentElement).toHaveClass("flex", "phone:flex-wrap");
    expect(screen.getByRole("button", { name: "Import" })).toHaveClass("phone:flex-1");
  });

  it("draws the pasted text as a design-system textarea, tall and resizable vertically", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");
    await user.click(screen.getByRole("button", { name: "From text" }));

    const text = screen.getByLabelText("Recipe text");
    expect(text).toHaveClass("min-h-36", "w-full", "resize-y");
    expect(text).toHaveClass("text-control");
  });

  it("puts the hint and Read recipe on one row, stacking on a phone", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");
    await user.click(screen.getByRole("button", { name: "From text" }));

    const button = screen.getByRole("button", { name: "Read recipe" });
    expect(button).toHaveClass("phone:flex-[1_0_100%]");
    expect(button.parentElement).toHaveClass("flex", "phone:flex-wrap");
  });

  it("keeps the picked draft's source name a link, underlined and in the accent", async () => {
    formBackend({});
    renderApp({
      pathname: "/recipes/new",
      state: { draft: { ...saved, source_label: "Budget Bytes" } },
    });

    const note = (await screen.findByText(/Prefilled from/)).parentElement!;
    expect(within(note).getByRole("link", { name: "Budget Bytes" })).toHaveClass(
      "underline",
      "text-primary-text",
    );
  });
});
