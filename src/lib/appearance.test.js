import test from "node:test";
import assert from "node:assert/strict";
import { appearanceOf, defaults, palettes, paletteStyle } from "./appearance.js";

test("old profiles keep their paper and invalid appearance settings fall back", () => {
  assert.deepEqual(appearanceOf({surface:"mat"}), {...defaults, surface:"mat"});
  assert.deepEqual(appearanceOf({palette:"constructor",surface:"bad",typeface:"bad",reduceMotion:"false"}), defaults);
  assert.deepEqual(paletteStyle("classic"), {});
});

test("palette text has at least 4.5:1 contrast on paper, buttons and highlights", () => {
  function luminance(hex) {
    return hex.slice(1).match(/../g).reduce((total, part, i) => {
      const v = parseInt(part,16)/255;
      const l = v <= 0.04045 ? v/12.92 : ((v+0.055)/1.055)**2.4;
      return total + l * [0.2126,0.7152,0.0722][i];
    },0);
  }
  for (const [name,accent,action,highlight,tape,paper] of Object.values(palettes)) {
    const ink = name === "Classic" ? "#1C2E8C" : accent;
    for (const [dark,light] of [[action,"#FFF8E7"],[ink,paper],[ink,highlight],[ink,tape]]) {
      assert.ok((luminance(light)+0.05)/(luminance(dark)+0.05) >= 4.5, name+" "+dark+" "+light);
    }
  }
});
