/**
 * The header and the tab bar drawn in Tailwind and the design system.
 *
 * jsdom lays nothing out, so the classes that give the board's sizes stand in
 * for a browser's measurements here; both were checked by eye in one too.
 */

import { screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { PHONE } from "../../layout";
import { mockBackend } from "../../test/backend";
import { renderApp } from "../../test/render";
import { setViewportWidth } from "../../test/viewport";

beforeEach(() => {
  mockBackend({
    "GET /api/pricing/status": { enabled: false, store: null },
    "GET /api/recipes": { items: [], total: 0, page: 1, per_page: 24 },
    "GET /api/recipes/tags": [],
    "GET /api/ingredients": { ingredients: [], suggestions: [] },
  });
});

const TAP = "min-h-(--control-height-comfortable)";
const nav = () => screen.getByRole("navigation", { name: "Sections" });
/** The app's header, by its brand: a page has a header of its own inside main. */
const header = () =>
  screen.getByRole("link", { name: "Rude Food" }).closest("header")!;
const inner = () => header().firstElementChild!;

describe("the header", () => {
  it("is a card along the top that the page scrolls under", () => {
    renderApp("/recipes");
    expect(header()).toHaveClass(
      "sticky",
      "top-0",
      "z-20",
      "bg-card",
      "border-border",
    );
  });

  it("keeps to the page's measure and gutters, insets and all", () => {
    renderApp("/recipes");
    expect(inner()).toHaveClass(
      "max-w-page",
      "px-6",
      "phone:pl-(--page-gutter-left)",
      "phone:pr-(--page-gutter-right)",
    );
  });

  it("widens with the Plan page, and the page under it", () => {
    renderApp("/plan");
    expect(inner()).toHaveClass("max-w-planner");
    expect(inner()).not.toHaveClass("max-w-page");
    expect(screen.getByRole("main")).toHaveClass("max-w-planner");
  });

  it("sets the brand in the board's type", () => {
    renderApp("/recipes");
    expect(screen.getByRole("link", { name: "Rude Food" })).toHaveClass(
      TAP,
      "gap-2",
      "text-xl",
      "font-semibold",
    );
  });

  it("gives every link a fingertip's height, and words a touch screen can read", () => {
    renderApp("/recipes");
    for (const link of within(nav()).getAllByRole("link")) {
      expect(link).toHaveClass(TAP, "text-sm", "pointer-coarse:text-base");
    }
    expect(within(header()).getByRole("link", { name: "Settings" })).toHaveClass(
      "size-(--control-height-comfortable)",
    );
  });
});

describe("the page", () => {
  it("keeps to the page's measure and gutters, and clears the tab bar on a phone", () => {
    renderApp("/recipes");
    expect(screen.getByRole("main")).toHaveClass(
      "max-w-page",
      "pt-8",
      "pb-16",
      "pl-(--page-gutter-left)",
      "pr-(--page-gutter-right)",
      "phone:pb-[calc(--spacing(16)+var(--tab-bar-height))]",
    );
  });

  it("makes room at its end while the install card floats over it", () => {
    renderApp("/recipes");
    expect(screen.getByRole("main")).toHaveClass(
      "group-has-data-[slot=install-hint]/shell:pb-24",
      "phone:group-has-data-[slot=install-hint]/shell:pb-[calc(--spacing(32)+var(--tab-bar-height))]",
    );
    expect(screen.getByRole("main").parentElement).toHaveClass("group/shell");
  });
});

describe("the tab bar", () => {
  beforeEach(() => setViewportWidth(PHONE));

  it("is fixed along the bottom and clears the home indicator", () => {
    renderApp("/recipes");
    expect(nav()).toHaveClass(
      "fixed",
      "inset-x-0",
      "bottom-0",
      "pb-[env(safe-area-inset-bottom)]",
      "z-20",
      "bg-card",
      "border-border",
    );
  });

  it("gives each tab a fifth, as tall as the room the page leaves for it", () => {
    renderApp("/recipes");
    expect(nav().children).toHaveLength(5);
    for (const tab of nav().children) {
      expect(tab).toHaveClass("flex-1", "min-w-0", "min-h-(--tab-bar-height)");
    }
  });

  it("draws More as it draws any tab, so it can be drawn as current", () => {
    renderApp("/settings");
    const more = within(nav()).getByRole("button", { name: "More" });
    const home = within(nav()).getByRole("link", { name: "Home" });
    expect(more.className.split(" ").sort()).toEqual(home.className.split(" ").sort());
  });

  it("sets More's menu in the app's face, its rows a fingertip tall", async () => {
    const { user } = renderApp("/settings");
    await user.click(within(nav()).getByRole("button", { name: "More" }));
    expect(await screen.findByRole("menu")).toHaveClass("font-sans", "tracking-normal");
    for (const item of screen.getAllByRole("menuitem")) expect(item).toHaveClass(TAP);
  });
});
