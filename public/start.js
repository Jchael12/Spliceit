// Run before the overview paints. The app verifies the session on /dashboard.
(() => {
  try {
    const session = localStorage.getItem("splitink.auth.token");
    const returning = localStorage.getItem("spliceit.visited") ||
      localStorage.getItem("splitink.help.seen");
    if (location.pathname === "/" && (session || returning)) {
      document.documentElement.hidden = true;
      location.replace(session ? "/dashboard" : "/login");
      return;
    }
    localStorage.setItem("spliceit.visited", "1");
  } catch {
    // The public page remains accessible when browser storage is blocked.
    document.documentElement.hidden = false;
  }
})();
