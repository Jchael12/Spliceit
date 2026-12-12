/**
 * True when the device has a mouse or trackpad. Phones and tablets report a
 * coarse pointer, so search boxes and autofocus should stay closed there and
 * keep the on-screen keyboard hidden until the user taps a field.
 */
export function hasFinePointer() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return true;
  }
  return window.matchMedia("(pointer: fine)").matches;
}
