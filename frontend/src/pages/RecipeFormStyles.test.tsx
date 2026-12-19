/**
 * The recipe form drawn in Tailwind and the design system, part by part.
 *
 * Each state renders no class the old stylesheet still draws, and sets its
 * own box on every paragraph and list, since preflight is off. jsdom lays
 * nothing out, so the classes that give the sizes stand in for a browser's
 * measurements here; the page was checked by eye in one too.
 *
 * The import box is the root `oldClassesIn` leaves out, so what is checked there is a
 * copy of it in a wrapper.
 */

import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FORM_ABOVE_TAB_BAR } from "../components/form/styles";
import { HttpError, mockBackend, type Routes } from "../test/backend";
import { pastedRecipeDraft, recipe, recipeDraft } from "../test/fixtures";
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
    screen.queryByRole("group", { name: "Import a recipe" }) ??
    screen.queryByText(/Prefilled from/);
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
        formBackend({
          "POST /api/import/recipe": new HttpError(422, "No recipe found on that page."),
        });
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

  it("draws the pasted text as a tall textarea, resizable vertically", async () => {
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

describe("the recipe form", () => {
  const stored = recipe({
    id: 7,
    title: "Weeknight chicken curry",
    image_filename: "curry.jpg",
    tags: ["quick", "dinner"],
    ingredients: ["a", "b", "c", "d", "e"].map((name, i) => ({
      id: i + 1,
      name,
      quantity: 1,
      unit: "cup",
    })),
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "a new recipe",
      async () => {
        formBackend({});
        renderApp("/recipes/new");
      },
    ],
    [
      "an edit with a photo, tags and five ingredients",
      async () => {
        formBackend({ "GET /api/recipes/:id": stored });
        renderApp("/recipes/7/edit");
        await screen.findByAltText("Recipe preview");
        expect(screen.getAllByLabelText("Quantity")).toHaveLength(5);
      },
    ],
    [
      "a refused save",
      async () => {
        formBackend({});
        const { user } = renderApp("/recipes/new");
        await user.click(screen.getByRole("button", { name: "Create recipe" }));
        await screen.findByText("Give your recipe a title.");
      },
    ],
    [
      "a failed load",
      async () => {
        formBackend({ "GET /api/recipes/:id": new HttpError(500, "Database is down") });
        renderApp("/recipes/7/edit");
        await screen.findByRole("heading", { name: "Couldn't load this recipe" });
      },
    ],
  ])("draws %s with no old class and no browser margins", async (_name, reach) => {
    await reach();

    const main = screen.getByRole("main");
    // The page's header and the tag field's live region are the old sheet's still.
    const allowed = ["page-header", "visually-hidden"];
    expect(oldClassesIn(main).filter((name) => !allowed.includes(name))).toEqual([]);
    expectNoBrowserMargins(main);
  });

  it("is one column at the width of the import box, 24px between its parts", () => {
    formBackend({});
    renderApp("/recipes/new");

    expect(screen.getByLabelText("Title").closest("form")).toHaveClass(
      "flex",
      "flex-col",
      "gap-6",
      "max-w-190",
    );
  });

  it("keeps Prep, Cook and Servings in one row, never wrapping, at the narrowest width", () => {
    formBackend({});
    renderApp("/recipes/new");

    const row = screen.getByLabelText("Prep (min)").closest("form > div")!;
    expect(row).toHaveClass("flex");
    expect(row).not.toHaveClass("flex-wrap");
    expect(row).toContainElement(screen.getByLabelText("Cook (min)"));
    expect(row).toContainElement(screen.getByLabelText("Servings"));
    // Equal shares that may shrink, so the three and their gaps fit even 320px.
    expect(screen.getByLabelText("Servings").parentElement).toHaveClass("min-w-0", "flex-1");
  });

  it("grows the description to ten lines, and sets the instructions at eight", () => {
    formBackend({});
    renderApp("/recipes/new");

    const description = screen.getByLabelText("Description");
    expect(description).toHaveAttribute("rows", "2");
    expect(description.style.getPropertyValue("--textarea-max-rows")).toBe("10");
    expect(screen.getByLabelText("Instructions")).toHaveAttribute("rows", "8");
  });

  it("draws each meal as a design-system checkbox", () => {
    formBackend({});
    renderApp("/recipes/new");

    const meals = screen.getByRole("group", { name: "Meals" });
    expect(within(meals).getAllByRole("checkbox")).toHaveLength(4);
    expect(within(meals).getByRole("checkbox", { name: "Dinner" }).closest("label")).toHaveClass(
      "min-h-(--control-height)",
    );
  });

  it("keeps the photo's picker out of sight inside its button, ringed by the keyboard", () => {
    formBackend({});
    renderApp("/recipes/new");

    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input).toHaveClass("sr-only");
    expect(input.closest("label")).toHaveClass("has-[input:focus-visible]:outline-ring");
  });

  it("draws the preview 4:3, smaller on a phone", async () => {
    formBackend({ "GET /api/recipes/:id": stored });
    renderApp("/recipes/7/edit");

    expect(await screen.findByAltText("Recipe preview")).toHaveClass(
      "aspect-4/3",
      "w-37",
      "phone:w-30",
    );
  });

  it("draws each ingredient as a row of the three fields, wrapped to two lines on a phone", () => {
    formBackend({});
    renderApp("/recipes/new");

    const row = screen.getByLabelText("Ingredient name").parentElement!;
    expect(row).toHaveClass(
      "grid",
      "grid-cols-[auto_90px_110px_1fr_auto]",
      "phone:grid-cols-[auto_1fr_1fr_auto]",
    );
    // Grid tracks and inputs both need to be allowed below an input's own width.
    for (const label of ["Quantity", "Unit", "Ingredient name"]) {
      expect(screen.getByLabelText(label)).toHaveClass("min-w-0", "text-control");
    }
    // The name takes the first line with the remove button; the amounts the second.
    expect(screen.getByLabelText("Ingredient name")).toHaveClass(
      "phone:row-start-1",
      "phone:col-span-2",
    );
    expect(screen.getByLabelText("Quantity")).toHaveClass("phone:row-start-2");
    expect(screen.getByLabelText("Unit")).toHaveClass("phone:row-start-2");
  });

  it("makes the handle a narrow ghost button that takes no touch gestures of its own", () => {
    formBackend({});
    renderApp("/recipes/new");

    const handle = screen.getByRole("button", { name: "Move ingredient" });
    expect(handle).toHaveClass(
      "touch-none",
      "w-5.5",
      "pointer-coarse:w-11",
      "phone:h-full",
    );
    expect(handle.querySelector("svg")).toHaveAttribute("viewBox", "0 0 10 16");
  });

  it("spaces the rows 6px apart, 16px on a phone, and Add ingredient 12px under the last", () => {
    formBackend({});
    renderApp("/recipes/new");

    const list = screen.getByLabelText("Ingredient name").parentElement!.parentElement!;
    expect(list).toHaveClass("gap-1.5", "phone:gap-4");
    expect(screen.getByRole("button", { name: "Add ingredient" })).toHaveClass("mt-1.5");
  });

  it("keeps the rows the only children of their list, and the announcement outside it", () => {
    formBackend({});
    renderApp("/recipes/new");

    const list = screen.getByLabelText("Ingredient name").parentElement!.parentElement!;
    expect(list.children).toHaveLength(1);
    expect(list).not.toContainElement(within(list.closest("fieldset")!).getByRole("status"));
  });

  it("clears the tab bar when the title or a refusal is scrolled to, on a phone", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");
    await user.click(screen.getByRole("button", { name: "Create recipe" }));

    const refusal = await screen.findByRole("alert");
    expect(refusal).toHaveClass(FORM_ABOVE_TAB_BAR);
    expect(screen.getByLabelText("Title").parentElement).toHaveClass(FORM_ABOVE_TAB_BAR);
  });

  it("lifts a dragged row, and slides the others only while it is dragged", async () => {
    formBackend({});
    const { user } = renderApp("/recipes/new");
    await user.click(screen.getByRole("button", { name: "Add ingredient" }));
    const [first, second] = screen
      .getAllByLabelText("Ingredient name")
      .map((name) => name.parentElement!);
    expect(second).not.toHaveClass("transition-transform");

    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Move ingredient" })[0], {
      pointerId: 1,
      button: 0,
      clientY: 20,
    });

    expect(first).toHaveClass("relative", "z-1", "bg-card", "shadow-md");
    expect(second).toHaveClass("transition-transform", "motion-reduce:transition-none");
    expect(second).not.toHaveClass("shadow-md");
    expect(first.parentElement).toHaveClass("select-none");
  });
});
