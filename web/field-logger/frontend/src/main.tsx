import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/base.css";
import "./styles/field.css";

const container = document.getElementById("root");
if (!container) throw new Error("Root element is missing.");

// Service worker caches the app shell + hashed assets for offline use.
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  });
}

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
