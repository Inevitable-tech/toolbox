// Inspect a small thumbnail. A blank white frame or one with only a short
// monochrome line in its top left corner is unusable as a site preview.
export function isEmptyCapture(rgba: Uint8ClampedArray, width: number, height: number) {
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (rgba[i + 3] < 16 || Math.min(r, g, b) >= 248) continue;
    const pixel = i / 4;
    if (pixel % width >= width * 0.12 || Math.floor(pixel / width) >= height * 0.055 ||
        Math.max(r, g, b) - Math.min(r, g, b) > 16) return false;
  }
  return true;
}
