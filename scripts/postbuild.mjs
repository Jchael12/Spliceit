import { rename, access } from "node:fs/promises";

// Vercel serves existing files before applying rewrites, so the SPA shell must
// not be named index.html: "/" is the public landing page for Google brand
// verification. Keep the shell as app.html and rewrite app routes to it.
const from = "dist/index.html";
const to = "dist/app.html";

try {
  await access(from);
} catch {
  console.error(`${from} is missing. Run vite build first.`);
  process.exit(1);
}

await rename(from, to);

if (process.env.SPLICEIT_CHECK_LIVE === "1") {
  await import("./check-live.mjs");
}
