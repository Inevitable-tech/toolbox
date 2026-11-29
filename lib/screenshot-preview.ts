// Inspect a small thumbnail. A blank white frame or one with only a short
// monochrome line in its top left corner is unusable as a site preview.
export function isEmptyCapture(rgba: Uint8ClampedArray, width: number, height: number) {
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (rgba[i + 3] < 16 || Math.min(r, g, b) >= 248) continue;
    const pixel = i / 4;
    if (pixel % width >= width * 0.12 || Math.floor(pixel / width) >= height * 0.055 ||
        Math.max(r, g, b) - Math.min(r, g, b) > 48) return false;
  }
  return true;
}

export function screenshotPreviewState(image: HTMLImageElement) {
  if (!image.src.startsWith("https://image.thum.io/")) return "loaded";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 180;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (isEmptyCapture(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)) return "error";
    }
  } catch { /* Keep the preview if the browser disallows canvas inspection. */ }
  return "loaded";
}
