/**
 * The app shell, which is to say: can you get to every section from any other.
 *
 * On a phone the answer used to be no. The sections measured wider than the
 * screen laid out as a row in the top bar, so the last of them sat past the
 * right-hand edge. The tab bar is what that overflow was traded for, with the
 * two sections it has no room for behind More, and these are the tests that
 * say so.
 */

import { act, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PHONE } from "./layout";
import { mockBackend } from "./test/backend";
import { renderApp } from "./test/render";
import { resizeViewport, setViewportWidth } from "./test/viewport";

const SECTIONS = ["Home", "Plan", "Recipes", "Groceries", "Ingredients"];
const TABS = ["Home", "Plan", "Recipes", "Groceries", "More"];

function shellBackend() {
  return mockBackend({
    "GET /api/pricing/status": { enabled: false, store: null },
    "GET /api/recipes": { items: [], total: 0, page: 1, per_page: 24 },
    "GET /api/recipes/tags": [],
    "GET /api/ingredients": { ingredients: [], suggestions: [] },
    "GET /api/labels": [],
    "GET /api/meal-plan": [],
    "GET /api/pantry": [],
  });
}

/** The one nav on the page, whichever of the two layouts rendered it. */
function nav(): HTMLElement {
  return screen.getByRole("navigation", { name: "Sections" });
}

/** The app's header, by its brand: a page has a header of its own inside main. */
const header = () =>
  screen.getByRole("link", { name: "Rude Food" }).closest("header")!;

/** The names of everything in the nav marked as where the reader is. */
const current = () =>
  [...nav().querySelectorAll("[aria-current='page']")].map((n) => n.textContent);

function onPhone(route: string) {
  setViewportWidth(375);
  shellBackend();
  return renderApp(route);
}

describe("App shell", () => {
  describe("on a wide window", () => {
    it("lists the five sections in the header, in order", () => {
      shellBackend();
      renderApp("/recipes");

      expect(header()).toContainElement(nav());
      expect(within(nav()).getAllByRole("link").map((n) => n.textContent)).toEqual(SECTIONS);
    });

    it("keeps Settings apart from them, as a link named for what it opens", () => {
      shellBackend();
      renderApp("/recipes");

      expect(within(nav()).queryByRole("link", { name: "Settings" })).toBeNull();
      const settings = within(header()).getByRole("link", { name: "Settings" });
      expect(settings).toHaveAttribute("href", "/settings");
      expect(settings).not.toHaveAttribute("aria-current");
    });

    it("marks Settings as current on Settings, and no section", () => {
      shellBackend();
      renderApp("/settings");

      expect(within(header()).getByRole("link", { name: "Settings" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(current()).toEqual([]);
    });

    it("has no More: everything is in sight", () => {
      shellBackend();
      renderApp("/recipes");

      expect(screen.queryByRole("button", { name: "More" })).toBeNull();
    });

    it("marks Home only on Home", async () => {
      shellBackend();
      const { user } = renderApp("/");
      expect(current()).toEqual(["Home"]);
      // The brand goes there too, and is not a second place to be.
      expect(within(header()).getByRole("link", { name: "Rude Food" })).not.toHaveAttribute(
        "aria-current",
      );

      await user.click(within(nav()).getByRole("link", { name: "Recipes" }));
      expect(current()).toEqual(["Recipes"]);
    });
  });

  describe("on a phone", () => {
    it("moves the sections out of the header to a tab bar after the page", () => {
      onPhone("/recipes");

      expect(header()).not.toContainElement(nav());
      const order = screen.getByRole("main").compareDocumentPosition(nav());
      expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("has five tabs, the last of them More", () => {
      onPhone("/recipes");

      expect([...nav().children].map((n) => n.textContent)).toEqual(TABS);
      expect(within(nav()).getByRole("button", { name: "More" })).toBeInTheDocument();
    });

    it("leaves the brand alone in the header", () => {
      onPhone("/recipes");

      expect(within(header()).getAllByRole("link")).toEqual([
        within(header()).getByRole("link", { name: "Rude Food" }),
      ]);
    });

    it("marks the section being viewed, and not More", () => {
      onPhone("/groceries");

      expect(current()).toEqual(["Groceries"]);
    });

    it("marks Home only on Home", async () => {
      const { user } = onPhone("/");
      expect(current()).toEqual(["Home"]);

      await user.click(within(nav()).getByRole("link", { name: "Recipes" }));
      expect(current()).toEqual(["Recipes"]);
    });

    it("opens Ingredients and Settings from More", async () => {
      const { user } = onPhone("/recipes");

      await user.click(within(nav()).getByRole("button", { name: "More" }));
      const menu = await screen.findByRole("menu", { name: "More" });
      expect(within(menu).getAllByRole("menuitem").map((n) => n.textContent)).toEqual([
        "Ingredients",
        "Settings",
      ]);
      expect(menu.querySelector("[aria-current]")).toBeNull();

      await user.click(within(menu).getByRole("menuitem", { name: "Ingredients" }));
      expect(await screen.findByRole("heading", { name: "Ingredients" })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

      await user.click(within(nav()).getByRole("button", { name: "More" }));
      await user.click(await screen.findByRole("menuitem", { name: "Settings" }));
      expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    });

    it("opens and works from the keyboard", async () => {
      const { user } = onPhone("/recipes");

      within(nav()).getByRole("button", { name: "More" }).focus();
      await user.keyboard("{Enter}");
      await waitFor(() =>
        expect(screen.getByRole("menuitem", { name: "Ingredients" })).toHaveFocus(),
      );
      await user.keyboard("{ArrowDown}{Enter}");
      expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    });

    it("marks More as current on Settings", async () => {
      const { user } = onPhone("/settings");

      expect(current()).toEqual(["More"]);

      await user.click(within(nav()).getByRole("button", { name: "More" }));
      expect(await screen.findByRole("menuitem", { name: "Settings" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(screen.getByRole("menuitem", { name: "Ingredients" })).not.toHaveAttribute(
        "aria-current",
      );
    });

    it.each(["/ingredients", "/ingredients/soy-sauce"])("marks More as current on %s", (route) => {
      onPhone(route);

      expect(current()).toEqual(["More"]);
    });
  });

  it("steps aside for cook mode, which has the whole screen", async () => {
    setViewportWidth(375);
    mockBackend({
      "GET /api/recipes/:id": {
        id: 1,
        title: "Curry",
        description: "",
        image_filename: null,
        prep_minutes: null,
        cook_minutes: null,
        servings: null,
        tags: [],
        instructions: "Simmer",
        ingredients: [],
      },
    });
    renderApp("/recipes/1/cook");

    expect(await screen.findByRole("heading", { name: "Curry" })).toBeVisible();
    expect(screen.queryByRole("navigation", { name: "Sections" })).toBeNull();
    expect(screen.queryByText("Rude Food")).toBeNull();
  });

  it("hands over at the width the stylesheet does", () => {
    setViewportWidth(PHONE);
    shellBackend();
    renderApp("/recipes");
    expect(within(nav()).getByRole("button", { name: "More" })).toBeInTheDocument();

    act(() => resizeViewport(PHONE + 1));
    expect(header()).toContainElement(nav());
    expect(screen.queryByRole("button", { name: "More" })).toBeNull();
  });
});

describe("the planner's old address", () => {
  it("sends the planner's old address to the plan, query and all", async () => {
    mockBackend({
      "GET /api/labels": [{ id: 3, name: "Dad", meals: 0 }],
      "GET /api/meal-plan": [],
    });
    renderApp("/planner?label=3");

    expect(await screen.findByRole("heading", { name: "Plan" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Labels: Dad" })).toBeVisible();
  });
});

describe("an address that matches no page", () => {
  it.each(["/no-such-page", "/styleguide", "/recipes/1/nope"])(
    "says so inside the shell at %s, with a way Home",
    async (path) => {
      shellBackend();
      const { user } = renderApp(path);

      expect(screen.getByRole("heading", { level: 1, name: "Nothing here" })).toBeInTheDocument();
      expect(
        screen.getByText(`The address ${path} does not match a page in Rude Food.`),
      ).toBeInTheDocument();
      // Inside the shell: the sections are still there to go on from.
      expect(nav()).toBeInTheDocument();

      await user.click(screen.getByRole("link", { name: "Go to Home" }));
      expect(await screen.findByRole("heading", { name: /This week/ })).toBeInTheDocument();
    },
  );
});
