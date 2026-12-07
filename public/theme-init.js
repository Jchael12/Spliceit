// Apply a saved theme before first paint so dark mode does not flash light.
(() => {
  try {
    const stored = localStorage.getItem("splitink.theme");
    if (stored === "light" || stored === "dark") {
      document.documentElement.dataset.plopTheme = stored;
    }
  } catch {
    // Storage can be unavailable; the in-app preference still works.
  }
})();
