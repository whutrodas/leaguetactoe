import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { App } from "./App.js";
import "./i18n/index.js";
import { restoreSavedSeat } from "./lib/connection.js";
import "./theme.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
restoreSavedSeat();
createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
