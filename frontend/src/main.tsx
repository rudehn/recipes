import { LucideProvider } from "lucide-react";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import App from "./App";
import "./app.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {/* The design system's ICON_STROKE, as a literal: importing it from @rudehn/ui pulls in the whole package until it tree-shakes. Switch back then. */}
    <LucideProvider strokeWidth={1.75}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </LucideProvider>
  </React.StrictMode>,
);
