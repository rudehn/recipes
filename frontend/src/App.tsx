import { Suspense, lazy } from "react";
import { NavLink, Navigate, Outlet, Route, Routes, useLocation, useParams } from "react-router-dom";

import { InstallHint } from "./components/InstallHint";
import { PHONE, below } from "./layout";
import CookPage from "./pages/CookPage";
import GroceryPage from "./pages/GroceryPage";
import HomePage from "./pages/HomePage";
import IngredientPage from "./pages/IngredientPage";
import IngredientsPage from "./pages/IngredientsPage";
import PlannerPage from "./pages/PlannerPage";
import RecipeDetailPage from "./pages/RecipeDetailPage";
import RecipeFormPage from "./pages/RecipeFormPage";
import RecipeSearchPage from "./pages/RecipeSearchPage";
import RecipesPage from "./pages/RecipesPage";
import SettingsPage from "./pages/SettingsPage";
import { useMediaQuery } from "./useMediaQuery";
import pot from "./assets/pot.svg";

/**
 * A development tool that still ships, so the system can be checked on the
 * phone it has to look right on rather than only on a laptop. Split into its
 * own chunk, since it costs the cook nothing until someone asks for it, and
 * deliberately absent from the nav: it is a workbench, not a fifth section of
 * the app.
 */
const StyleguidePage = lazy(() => import("./pages/StyleguidePage"));

/**
 * The sections of the app, in the order they are worked through: find a
 * recipe, plan the week, shop for it.
 *
 * The glyph is only ever shown by the phone's tab bar, where a label alone at
 * a fifth of the screen width is both unreadable and untappable. It is marked
 * aria-hidden there, so the label is the accessible name in both layouts and
 * the two cannot describe different things.
 */
const SECTIONS = [
  { to: "/recipes", label: "Recipes", glyph: "📖" },
  { to: "/plan", label: "Plan", glyph: "📅" },
  { to: "/groceries", label: "Groceries", glyph: "🛒" },
  { to: "/ingredients", label: "Ingredients", glyph: "🥕" },
  // Always here: the planner's labels are managed on it, pricing or not.
  { to: "/settings", label: "Settings", glyph: "⚙️" },
];

function Nav({ className, sections }: { className: string; sections: typeof SECTIONS }) {
  return (
    <nav className={className} aria-label="Sections">
      {sections.map((section) => (
        <NavLink key={section.to} to={section.to}>
          <span className="nav-glyph" aria-hidden>
            {section.glyph}
          </span>
          <span className="nav-label">{section.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/**
 * The route table.
 *
 * Cook mode stands outside the shell: it is a screen to be used at arm's length
 * with messy hands, and the top bar and tab bar would only be things to hit by
 * mistake - the tab bar sitting exactly where Back and Next want to be.
 */
export default function App() {
  return (
    <Routes>
      <Route path="/recipes/:id/cook" element={<CookPage />} />
      <Route element={<Shell />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/recipes" element={<RecipesPage />} />
        <Route path="/recipes/search" element={<RecipeSearchPage />} />
        <Route path="/recipes/new" element={<RecipeFormPage />} />
        <Route path="/recipes/:id" element={<RecipeDetailPage />} />
        <Route path="/recipes/:id/edit" element={<RecipeFormPage />} />
        <Route path="/plan" element={<PlannerPage />} />
        <Route path="/planner" element={<RedirectKeepingSearch to="/plan" />} />
        <Route path="/groceries" element={<GroceryPage />} />
        <Route path="/ingredients" element={<IngredientsPage />} />
        <Route path="/ingredients/:key" element={<IngredientRoute />} />
        {/* Pantry's old address, kept for bookmarks and the installed app's
            shortcuts: its job is the Ingredients tab's Staples view now. */}
        <Route path="/pantry" element={<Navigate to="/ingredients" replace />} />
        {/* Registered whether or not pricing is on, so the page can explain
            itself to anyone who follows a link to it. */}
        <Route path="/settings" element={<SettingsPage />} />
        <Route
          path="/styleguide"
          element={
            <Suspense fallback={<p className="list-status">Loading…</p>}>
              <StyleguidePage />
            </Suspense>
          }
        />
      </Route>
    </Routes>
  );
}

/** A moved address's redirect, which keeps the query (the planner's label filter lives in it). */
function RedirectKeepingSearch({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={{ pathname: to, search }} replace />;
}

/**
 * An ingredient's page, started afresh for each ingredient. React keeps a
 * route's component when only its parameter changes, so following "Now
 * shops as black beans" from one ingredient to another carried over the
 * banner, an open fixer or picker, and the last ingredient's data.
 */
function IngredientRoute() {
  const { key } = useParams();
  return <IngredientPage key={key} />;
}

function Shell() {
  /*
   * On a phone the five sections move out of the top bar and into a tab bar
   * along the bottom edge: they measure 387px laid out as a row of pills,
   * which is wider than the screen, and the last of them was simply off it.
   *
   * Rendered in one place or the other rather than styled into position,
   * because the top bar carries a backdrop-filter - and a filtered element is
   * a containing block for anything fixed inside it, so a tab bar that stayed
   * in the header would anchor itself to the header rather than to the
   * bottom of the screen.
   */
  const phone = useMediaQuery(below(PHONE));

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" className="brand">
            <img className="mark" src={pot} alt="" />
            <span className="word">Rude Food</span>
          </NavLink>
          {!phone && <Nav className="nav" sections={SECTIONS} />}
        </div>
      </header>
      <main className="page">
        <Outlet />
      </main>
      {/* Last in the shell so it comes after the page in reading order: it is
          an aside about the app itself, and nothing on the page depends on it.
          Where it appears on screen is the stylesheet's business. */}
      <InstallHint />
      {phone && <Nav className="tabbar" sections={SECTIONS} />}
    </div>
  );
}
