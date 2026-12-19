/**
 * Home drawn in Tailwind and the design system, part by part.
 *
 * jsdom lays nothing out, so the classes that give the board's sizes stand in
 * for a browser's measurements here; the page was checked by eye in one too.
 */

import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { WEEK_GRID } from "../layout";
import { HttpError, mockBackend, type Routes } from "../test/backend";
import {
  cartStatus,
  groceryItem,
  groceryList,
  ingredientList,
  ingredientSummary,
  plannedMeal,
  recipeSummary,
} from "../test/fixtures";
import { renderApp } from "../test/render";
import { expectNoBrowserMargins, oldClassesIn } from "../test/screenStyles";
import { setViewportWidth } from "../test/viewport";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 15, 17, 0) });
});
afterEach(() => {
  vi.useRealTimers();
});

const bowls = recipeSummary({ id: 55, title: "Turkey Bowls", image_filename: "bowls.jpg" });
const burgers = recipeSummary({ id: 10, title: "Burger Bowls" });

const backend = (routes: Routes = {}) =>
  mockBackend({
    "GET /api/meal-plan": [
      plannedMeal({ plan_date: "2026-12-14", recipe: burgers }),
      plannedMeal({ plan_date: "2026-12-15", recipe: bowls }),
    ],
    "GET /api/grocery-list": groceryList({
      items: [groceryItem()],
      pantry_restock: [groceryItem({ name: "eggs", from_pantry: true })],
    }),
    "GET /api/grocery-list/prices": { pricing: null, lines: [] },
    "GET /api/cart/status": cartStatus({
      connected: true,
      last_sent_at: "2026-12-13T17:00:00",
      list_sent_at: "2026-12-13T17:00:00",
    }),
    "GET /api/meal-plan/picks": [
      { id: 1, week_start: "2026-12-14", recipe: recipeSummary(), suggested: true },
    ],
    "GET /api/ingredients": ingredientList(ingredientSummary({ problems: ["no_food"] })),
    "GET /api/recipes/:id/cost": () => Response.json(null),
    ...routes,
  });

const night = (text: string) =>
  within(screen.getByRole("region", { name: "This week" })).getByText(text).closest("li")!;

describe("the Home page", () => {
  it.each<[string, number, Routes, string | RegExp]>([
    ["the board's week", 1280, {}, /^See it$/],
    ["a phone", 390, {}, /^See it$/],
    ["nothing planned", 1280, { "GET /api/meal-plan": [] }, "Nothing planned tonight"],
    [
      "a failed plan",
      1280,
      { "GET /api/meal-plan": new HttpError(500, "Down") },
      /Out at home/,
    ],
  ])("draws %s with no old class and no browser margins", async (_, width, routes, reach) => {
    setViewportWidth(width);
    backend(routes);
    renderApp("/");
    await screen.findByText(reach);

    const main = screen.getByRole("main");
    expect(oldClassesIn(main)).toEqual([]);
    expectNoBrowserMargins(main);
  });

  it.each([
    [WEEK_GRID + 1, "grid"],
    [WEEK_GRID, "flex-col"],
  ])("lays the week out at %ipx as %s", async (width, shape) => {
    setViewportWidth(width);
    backend();
    renderApp("/");
    await screen.findByText("See it");
    expect(within(screen.getByRole("region", { name: "This week" })).getByRole("list")).toHaveClass(
      shape,
    );
  });

  it("outlines tonight, mutes the past and dashes an open night", async () => {
    backend();
    renderApp("/");
    await screen.findByText("See it");

    expect(night("Tue Dec 15 · tonight")).toHaveClass("border-2", "border-primary");
    expect(within(night("Mon Dec 14")).getByRole("link").parentElement).toHaveClass(
      "text-muted-foreground",
    );
    expect(night("Sun Dec 20")).toHaveClass("border-dashed");
    expect(night("Mon Dec 14")).not.toHaveClass("border-dashed");
  });

  it("sets the photo 340px wide beside the text, and 200px tall above it on a phone", async () => {
    backend();
    renderApp("/");
    await screen.findByRole("link", { name: "Start cooking" });

    const photo = screen
      .getByRole("region", { name: /^Tonight/ })
      .querySelector<HTMLImageElement>("img")!;
    expect(photo.parentElement).toHaveClass("w-85", "phone:h-50", "phone:w-auto");
    expect(photo).toHaveAttribute("alt", "");
  });

  it("gives links in text 16px type and a fingertip's room on touch", async () => {
    backend();
    renderApp("/");
    const review = await screen.findByRole("link", { name: "Review them" });
    expect(review).toHaveClass("pointer-coarse:text-base", "after:-inset-3");
    // On a line of its own there, not 16px in the middle of a smaller sentence.
    expect(review).toHaveClass("inline-block", "pointer-coarse:block", "pointer-coarse:w-fit");
  });
});
