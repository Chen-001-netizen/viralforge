import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";
import "./styles-home.css";
import "./styles-studio.css";
import "./styles-modals.css";
import "./styles-models.css";
import "./styles-responsive.css";

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
