/**
 * The recipe page drawn in Tailwind and the design system, part by part.
 *
 * jsdom lays nothing out, so the classes that give the board's sizes stand in
 * for a browser's measurements here; the page was checked by eye in one too.
 */

import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { RecipePhoto } from "../components/RecipeBits";
import { mockBackend } from "../test/backend";
import { recipe } from "../test/fixtures";
import { renderApp } from "../test/render";
import { setViewportWidth } from "../test/viewport";

const curry = recipe({ id: 1, title: "Weeknight chicken curry", image_filename: "curry.jpg" });

const NUTRITION = {
  servings: 4,
  per_serving: { kcal: 173.2, protein_g: 18.6, fat_g: 8.7, carbs_g: 5.4, sodium_mg: 650 },
  counted: 2,
  total_lines: 2,
  lines: [],
};

const COST = {
  store: { location_id: "1", name: "Kroger - Riverside", address: "", chain: "KROGER" },
  total: 8.4,
  per_serving: 2.1,
  priced: 1,
  total_lines: 3,
  lines: [],
};

/** The file's own width, as the browser reads it once the image has loaded. */
function filesAre(width: number) {
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(width);
}

describe("the recipe page", () => {
  it("draws the photo 4:3 beside the text", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const photo = await screen.findByRole("img", { name: curry.title });
    expect(photo).toHaveClass("aspect-4/3", "object-cover", "phone:aspect-video");
  });

  it("sets the way back as tall as a control, in 16px type on a touch screen", async () => {
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");
    await screen.findByRole("heading", { name: curry.title });

    const back = within(screen.getByRole("main")).getByRole("link", { name: "Recipes" });
    expect(back).toHaveClass("min-h-(--control-height-comfortable)", "pointer-coarse:text-base");
  });

  it("draws no photo and no placeholder for a recipe without one", async () => {
    mockBackend({ "GET /api/recipes/:id": { ...curry, image_filename: null } });
    renderApp("/recipes/1");

    await screen.findByRole("heading", { name: curry.title });
    const main = screen.getByRole("main");
    expect(main.querySelector("img")).toBeNull();
    expect(main.textContent).not.toContain("🍽️");
  });

  it("caps the phone's full-bleed photo at its file's width", async () => {
    // A small photo stretched to a phone's width is a blur; centred at its own
    // width it is a sharp one.
    setViewportWidth(390);
    filesAre(320);
    mockBackend({ "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const photo = await screen.findByRole("img", { name: curry.title });
    fireEvent.load(photo);

    expect(photo.style.maxWidth).toBe("320px");
    expect(photo).toHaveClass("mx-auto");
  });

  it("sets the summary cards in two equal columns", async () => {
    mockBackend({
      "GET /api/recipes/:id/cost": COST,
      "GET /api/recipes/:id/nutrition": NUTRITION,
      "GET /api/recipes/:id": curry,
    });
    renderApp("/recipes/1");

    const card = (await screen.findByText("Per serving")).parentElement!;
    expect(card.parentElement).toHaveClass("grid", "grid-cols-2");
    expect(screen.getByText("Cost at Kroger - Riverside").parentElement!.parentElement).toBe(
      card.parentElement,
    );
  });

  it("keeps a lone summary card at half the width", async () => {
    mockBackend({ "GET /api/recipes/:id/nutrition": NUTRITION, "GET /api/recipes/:id": curry });
    renderApp("/recipes/1");

    const card = (await screen.findByText("Per serving")).parentElement!;
    expect(card.parentElement).toHaveClass("grid", "grid-cols-2");
  });
});

describe("a description", () => {
  it("keeps the line breaks written inside a paragraph", async () => {
    mockBackend({
      "GET /api/recipes/:id": { ...curry, description: "Fast and warming.\nServe hot." },
    });
    renderApp("/recipes/1");

    const paragraph = await screen.findByText(/^Fast and warming\./);
    expect(paragraph).toHaveClass("m-0", "whitespace-pre-line");
  });
});

describe("RecipePhoto", () => {
  it("caps itself at the file's width once loaded, with capToFile", () => {
    filesAre(640);
    render(<RecipePhoto recipe={curry} capToFile />);

    const photo = screen.getByRole("img");
    expect(photo.style.maxWidth).toBe("");
    fireEvent.load(photo);

    expect(photo.style.maxWidth).toBe("640px");
  });

  it("fills its box as before without it", () => {
    filesAre(640);
    render(<RecipePhoto recipe={curry} />);

    const photo = screen.getByRole("img");
    fireEvent.load(photo);

    expect(photo.style.maxWidth).toBe("");
  });
});
