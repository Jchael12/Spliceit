import { readFile, writeFile } from "node:fs/promises";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Avatar } from "@plop-ui/react";
import { FACES } from "../src/components/avatarFaces.js";

const MARKER = "<!--AVATAR_BACKDROP-->";
const TARGET = "dist/welcome.html";

const items = FACES.map((face) =>
  renderToStaticMarkup(
    h(
      "span",
      {
        className: "avatar-backdrop__item",
        style: {
          left: face.left,
          top: face.top,
          "--avatar-duration": face.duration,
          "--avatar-delay": face.delay,
        },
      },
      h(Avatar, { name: face.name, size: face.size, tilt: face.tilt }),
    ),
  ),
).join("");

let html;
try {
  html = await readFile(TARGET, "utf8");
} catch {
  console.error(`${TARGET} is missing. Run vite build first.`);
  process.exit(1);
}

if (!html.includes(MARKER)) {
  console.error(`${TARGET} is missing the ${MARKER} marker.`);
  process.exit(1);
}

await writeFile(TARGET, html.replace(MARKER, items));
console.log(`Injected ${FACES.length} backdrop faces into ${TARGET}.`);
