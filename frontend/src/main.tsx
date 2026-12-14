import { ICON_STROKE } from "@rudehn/ui";
import { LucideProvider } from "lucide-react";
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";

import App from "./App";
import "./app.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <LucideProvider strokeWidth={ICON_STROKE}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </LucideProvider>
  </React.StrictMode>,
);
