import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { AppProvider } from "./context/AppContext";
import "./index.css";

const invite = new URLSearchParams(location.search).get("join");
if (location.pathname === "/groups" && /^[a-z0-9-]{4,12}$/i.test(invite || "")) {
  sessionStorage.setItem("spliceit.invite", invite);
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);

const enableServiceWorker =
  import.meta.env.PROD || import.meta.env.VITE_ENABLE_SW === "1";

if (enableServiceWorker && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // Offline shell is optional; the app still works online.
    });
  });
}
