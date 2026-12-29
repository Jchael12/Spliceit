import { renderCredits } from "./scripts/credits.mjs";
import {readFileSync} from "node:fs";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const serverProxy = {
  "/api": {
    target: "http://127.0.0.1:8787",
    changeOrigin: true,
  },
};

const assets = {
  "worker.min.js":"tesseract.js/dist/worker.min.js",
  "tesseract-core-lstm.wasm.js":"tesseract.js-core/tesseract-core-lstm.wasm.js",
  "eng.traineddata.gz":"@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
};
const ocr = {
  name:"local-ocr",
  configureServer(server) {
    server.middlewares.use("/ocr",(req,res,next)=>{
      const name=req.url.slice(1);
      if (!Object.hasOwn(assets,name)) return next();
      res.setHeader("Content-Type",name.endsWith(".js")?"text/javascript":"application/octet-stream");
      res.end(readFileSync("node_modules/"+assets[name]));
    });
  },
  generateBundle() {
    for (const [name,path] of Object.entries(assets))
      this.emitFile({type:"asset",fileName:"ocr/"+name,source:readFileSync("node_modules/"+path)});
  }
};

// Mirror the public entry points and built SPA rewrites used by Vercel.
function entryRoutes(server, built) {
  server.middlewares.use((req, res, next) => {
    const path = req.url.split("?")[0];
    if (path === "/credits" || path === "/credits.html") {
      if (built) req.url = "/credits.html";
      else {
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        return res.end(renderCredits());
      }
    }
    if (path === "/" || path === "/welcome") req.url = "/welcome.html";
    else if (built && /^\/(dashboard|login|groups|expenses|balances|notifications|settings)(\/|$)/.test(path)) {
      req.url = "/app.html";
    }
    next();
  });
}

export default defineConfig({
  plugins: [react(), tailwindcss(), ocr, {
    name: "entry-routes",
    configureServer(server) { entryRoutes(server, false); },
    configurePreviewServer(server) { entryRoutes(server, true); },
  }],
  server: { host: "0.0.0.0", proxy: serverProxy },
  preview: { host: "0.0.0.0", proxy: serverProxy },
});
