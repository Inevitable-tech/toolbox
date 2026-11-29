export const CAPTURE_SAMPLE_WIDTH = 180;
export const CAPTURE_SAMPLE_HEIGHT = 96;

type CapturePixels = Uint8Array | Uint8ClampedArray;

// A blank white frame or one with only a short monochrome line in its top
// left corner is unusable as a site preview.
export function isEmptyCapture(rgba: CapturePixels, width: number, height: number) {
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (rgba[i + 3] < 16 || Math.min(r, g, b) >= 248) continue;
    const pixel = i / 4;
    if (pixel % width >= width * 0.12 || Math.floor(pixel / width) >= height * 0.055 ||
        Math.max(r, g, b) - Math.min(r, g, b) > 48) return false;
  }
  return true;
}

export function isUnusableCapture(rgba: CapturePixels, width: number, height: number) {
  if (isEmptyCapture(rgba, width, height)) return true;

  // Verification and access errors can also center a few lines of text on a
  // nearly uniform background, as in Observable's browser verification screen.
  const [backgroundRed, backgroundGreen, backgroundBlue, backgroundAlpha] = rgba;
  if (backgroundAlpha < 16 ||
      Math.max(backgroundRed, backgroundGreen, backgroundBlue) -
        Math.min(backgroundRed, backgroundGreen, backgroundBlue) > 12) return false;

  let foreground = 0;
  let left = width;
  let right = 0;
  let top = height;
  let bottom = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if (rgba[i + 3] < 16 ||
        (Math.abs(r - backgroundRed) <= 12 && Math.abs(g - backgroundGreen) <= 12 &&
         Math.abs(b - backgroundBlue) <= 12)) continue;
    foreground++;
    if (foreground > width * height * 0.02 || Math.max(r, g, b) - Math.min(r, g, b) > 48) return false;
    const x = (i / 4) % width;
    const y = Math.floor(i / 4 / width);
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return right - left < width * 0.6 && bottom - top < height * 0.25;
}

export function screenshotPreviewState(image: HTMLImageElement) {
  if (!image.src.startsWith("https://image.thum.io/")) return "loaded";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = CAPTURE_SAMPLE_WIDTH;
    canvas.height = CAPTURE_SAMPLE_HEIGHT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "error";
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return isUnusableCapture(data, canvas.width, canvas.height) ? "error" : "loaded";
  } catch { return "error"; }
}
