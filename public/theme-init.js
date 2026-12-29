// Apply a saved theme before first paint so dark mode does not flash light.
(() => {
  try {
    const stored = localStorage.getItem("splitink.theme");
    if (stored === "amoled") {
      document.documentElement.dataset.plopTheme = "dark";
      document.documentElement.toggleAttribute("data-amoled", true);
      document.getElementById("theme-color")?.setAttribute("content", "#000000");
    } else if (stored === "light" || stored === "dark") {
      document.documentElement.dataset.plopTheme = stored;
    }
    localStorage.setItem("spliceit.visited", "1");
  } catch {
    // Storage can be unavailable; the in-app preference still works.
  }
})();
