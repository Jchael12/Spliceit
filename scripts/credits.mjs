import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join, resolve, dirname } from "node:path";

const read = file => readFileSync(file, "utf8");
const esc = text => text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const license = name => read("licenses/" + name + ".txt");
const supplemental = {
  http_ece: ["http_ece"],
  tr46: ["tr46"],
  "qrcode.react": ["nayuki"],
  "web-push": ["mpl"],
  "@tesseract.js-data/eng": ["tessdata"],
  "tesseract.js": ["buffer", "ieee754", "base64-js"],
  "tesseract.js-core": ["tesseract", "leptonica", "giflib", "libjpeg", "libpng",
    "libtiff", "libwebp", "webp-patents", "openlibm", "zlib"],
};

function collect(packages, name, from = process.cwd(), deep = true) {
  let dir = from;
  while (!existsSync(join(dir,"node_modules",name,"package.json"))) {
    if (dir === dirname(dir)) throw new Error("Missing package " + name);
    dir = dirname(dir);
  }
  const root = resolve(dir,"node_modules",name);
  const info = JSON.parse(read(join(root,"package.json")));
  const id = name + "@" + info.version;
  if (packages.has(id)) return;
  const notices = readdirSync(root, {withFileTypes:true})
    .filter(file => file.isFile() && /^(licen[sc]e|copying|notice|ofl)([.-].*)?$/i.test(file.name))
    .map(file => [file.name, read(join(root,file.name))]);
  if (name.startsWith("@radix-ui/") && !notices.length) {
    notices.push(["Radix Primitives",license("radix")]);
  }
  if (name === "tesseract.js") {
    notices.push(["Worker bundle", read(join(root,"dist/worker.min.js.LICENSE.txt"))]);
  }
  for (const extra of supplemental[name] ?? []) notices.push([extra, license(extra)]);
  if (!notices.length || notices.some(([,text]) => !text.trim())) {
    throw new Error("Missing license text for " + id);
  }
  // The application copies only eng.traineddata.gz. The npm wrapper declares MIT.
  const label = name === "@tesseract.js-data/eng" ? "Apache-2.0 data · MIT package" :
    name === "lucide-react" ? "ISC + MIT" :
    name === "qrcode.react" ? "ISC + MIT" :
    name === "@plop-ui/fonts" ? "OFL-1.1 + MIT" : info.license?.type || info.license || "See notice";
  packages.set(id, { name, version:info.version, label, notices });
  if (deep) {
    for (const dep of Object.keys(info.dependencies || {})) collect(packages,dep,root);
  }
}

export function renderCredits() {
  const pkg = JSON.parse(read("package.json"));
  const packages = new Map();
  for (const name of Object.keys(pkg.dependencies)) collect(packages,name);
  for (const name of Object.keys(pkg.devDependencies)) collect(packages,name,process.cwd(),false);
  const list = [...packages.values()].sort((a,b) => a.name.localeCompare(b.name));
  const entries = list.map(({name,version,label,notices}) =>
    `<details><summary>${esc(name)} · ${esc(version)} · ${esc(label)}</summary>
    <a href="https://www.npmjs.com/package/${encodeURI(name)}/v/${encodeURIComponent(version)}">Package and source</a>
    ${notices.map(([title,text]) => "<h3>"+esc(title)+"</h3><pre>"+esc(text)+"</pre>").join("")}</details>`
  ).join("\n");
  const fonts = [
    ["Sketchpop", "Sketch", "https://github.com/Snorlark/plop-ui", "node_modules/@plop-ui/fonts/OFL.txt"],
    ["Inter", "Inter", "https://github.com/rsms/inter", "node_modules/@fontsource-variable/inter/LICENSE"],
    ["OpenMono", "Open Mono", "https://github.com/anomalyco/openmono", "public/fonts/OFL.txt"],
    ["JetBrains Mono", "JetBrains Mono", "https://github.com/JetBrains/JetBrainsMono", "node_modules/@fontsource-variable/jetbrains-mono/LICENSE"],
  ].map(([name,option,url,file]) => {
    const text = read(file);
    const copyright = text.split(/\r?\n\r?\n/)[0];
    if (!copyright.includes("Copyright") || !text.includes("SIL OPEN FONT LICENSE")) {
      throw new Error("Check font attribution for " + name);
    }
    return `<article><h3><a href="${url}">${name}</a>${name === option ? "" : " · "+option+" in Settings"}</h3>
      <p>${esc(copyright).replaceAll("\n","<br>")}</p>
      <details><summary>SIL Open Font License 1.1</summary><pre>${esc(text)}</pre></details></article>`;
  }).join("\n");
  return read("public/credits.html").replace("<!--FONTS-->", () => fonts)
    .replace("<!--NOTICES-->", () => entries);
}
