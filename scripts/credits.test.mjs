import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderCredits } from "./credits.mjs";

const html = renderCredits();

test("four embedded fonts include the copyright and full OFL", () => {
  const fonts = html.split('<section id="fonts">')[1].split("</section>")[0];
  for (const author of ["Lark Sigmuond Babao", "Inter Project Authors", "JetBrains Mono Project Authors",
    "Renzhi Li", "Ahmed Hatem", "Anomaly"]) assert.ok(fonts.includes(author), author);
  assert.equal(fonts.match(/SIL OPEN FONT LICENSE Version 1.1/g)?.length,4);
  assert.equal(fonts.match(/DISCLAIMER/g)?.length,4);
});

test("every listed package has a notice, including bundled libraries", () => {
  const pkg = JSON.parse(readFileSync("package.json","utf8"));
  for (const name of Object.keys({...pkg.dependencies,...pkg.devDependencies})) {
    assert.ok(html.includes("<summary>"+name+" · "),name);
  }
  for (const entry of html.matchAll(/<details>([\s\S]*?)<\/details>/g)) {
    assert.match(entry[1],/<pre>[\s\S]{300,}<\/pre>/);
  }
  for (const notice of ["Project Nayuki", "Cole Bemis", "WorkOS", "Martin Thomson",
    "Sebastian Mayr", "Independent JPEG Group", "Leptonica", "Fair Oaks Labs",
    "Mozilla Public License Version 2.0"]) assert.ok(html.includes(notice),notice);
});
