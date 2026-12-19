import { Suspense, lazy } from "react";
import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";

import { Shell } from "./components/shell/Shell";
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

/**
 * A development tool that still ships, so the system can be checked on the
 * phone it has to look right on rather than only on a laptop. Split into its
 * own chunk, since it costs the cook nothing until someone asks for it, and
 * deliberately absent from the nav: it is a workbench, not a section of the
 * app.
 */
const StyleguidePage = lazy(() => import("./pages/StyleguidePage"));

/**
 * The route table.
 *
 * Cook mode stands outside the shell: it is a screen to be used at arm's length
 * with messy hands, and the header and tab bar would only be things to hit by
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
