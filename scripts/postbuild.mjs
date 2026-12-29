import { renderCredits } from "./credits.mjs";
import { rename, access, readdir, readFile, writeFile } from "node:fs/promises";

// Vercel serves existing files before applying rewrites, so the SPA shell must
// not be named index.html: "/" is the public landing page for Google brand
// verification. Keep the shell as app.html and rewrite app routes to it.
await writeFile("dist/credits.html", renderCredits());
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

// Install each app shell together with its matching route bundles.
const assets = (await readdir("dist/assets"))
  .filter(name => /\.(js|css|woff2)$/.test(name))
  .sort().map(name => "/assets/" + name);
const worker = await readFile("public/sw.js", "utf8");
const { createHash } = await import("node:crypto");
const version = createHash("sha256").update(worker).update(JSON.stringify(assets))
  .update(await readFile("dist/credits.html")).update(await readFile(to)).digest("hex").slice(0, 16);
await writeFile("dist/sw.js", worker.replace("shell-v7", "shell-" + version)
  .replace("/* build assets */", JSON.stringify(assets).slice(1,-1)));
