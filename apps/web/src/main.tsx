import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/manrope";
import "@fontsource/marcellus";
import { BrowserRouter } from "react-router";
import { App } from "./App.js";
import "./i18n/index.js";
import { restoreSavedSeat } from "./lib/connection.js";
import { applyTheme, currentTheme } from "./lib/theme.js";
import "./theme.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
applyTheme(currentTheme());
restoreSavedSeat();
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
