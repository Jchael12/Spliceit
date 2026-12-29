// Ink, action, highlight, tape, paper, light desk, dark desk.
export const palettes = {
  classic: ["Classic", "#2848D8", "#D2381E", "#F6C445", "#A9B6EE", "#FFFDF7"],
  ocean: ["Ocean", "#164974", "#006B78", "#83E0D7", "#ABCBF4", "#F7FDFF", "#DCEEF6", "#0C2336"],
  forest: ["Forest", "#164E40", "#386633", "#D6E68A", "#9DD5BD", "#FBFDF4", "#E2EEDC", "#102C25"],
  lilac: ["Lilac", "#472F7A", "#7041AB", "#FFC7DC", "#CDBAF6", "#FCF9FF", "#EBE3FA", "#241A3C"],
  sunset: ["Sunset", "#732C43", "#AF3926", "#FFD083", "#FFB6A7", "#FFFAF4", "#FAE1D5", "#381D28"],
  mocha: ["Mocha", "#533827", "#824426", "#EDC28F", "#DAC4AB", "#FFFBF2", "#EDDFCC", "#2C211B"],
  slate: ["Slate", "#26374C", "#344F74", "#C0D4EE", "#C5CFDB", "#FCFCFD", "#E5E9EF", "#161E2A"],
};
export const surfaces = {
  poster: "Poster", mat: "Cutting mat", notebook: "Notebook",
  kraft: "Kraft", riso: "Riso", plain: "Plain",
};
export const fonts = { sketch: "Sketch", sans: "Sans", serif: "Serif", inter: "Inter", openmono: "Open Mono", jetbrains: "JetBrains Mono" };
export const defaults = { palette:"classic", surface:"poster", typeface:"sketch", reduceMotion:false };

export function appearanceOf(profile) {
  return {
    palette: Object.hasOwn(palettes, profile.palette) ? profile.palette : defaults.palette,
    surface: Object.hasOwn(surfaces, profile.surface) ? profile.surface : defaults.surface,
    typeface: Object.hasOwn(fonts, profile.typeface) ? profile.typeface : defaults.typeface,
    reduceMotion: profile.reduceMotion === true,
  };
}

export function paletteStyle(key) {
  if (key === "classic") return {};
  const [, ink, action, highlight, tape, paper, light, dark] = palettes[key];
  return {
    "--plop-ink": ink, "--plop-ink-text": ink,
    "--plop-ink-soft": `color-mix(in srgb, ${ink} 83%, white)`,
    "--plop-tomato": action, "--plop-mustard": highlight,
    "--plop-periwinkle": tape, "--plop-paper": paper, "--plop-sheet": paper,
    "--plop-shadow": `color-mix(in srgb, ${ink} 20%, transparent)`,
    "--desk-light": light, "--desk-dark": dark,
  };
}
