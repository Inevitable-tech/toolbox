import test from "node:test";
import assert from "node:assert/strict";
import { isEmptyCapture, isUnusableCapture } from "../lib/screenshot-preview.ts";

test("rejects blank and plain error captures but preserves sparse website artwork", () => {
  const w = 180, h = 96;
  const pixels = new Uint8ClampedArray(w * h * 4).fill(255);
  assert.equal(isEmptyCapture(pixels, w, h), true);
  for (let x = 2; x < 13; x++) pixels.fill(50, (w + x) * 4, (w + x) * 4 + 3);
  assert.equal(isEmptyCapture(pixels, w, h), true);
  // Chrome retains coloured subpixel edges around the black denial text.
  pixels.set([198, 214, 228, 255], (w + 2) * 4);
  assert.equal(isEmptyCapture(pixels, w, h), true);
  pixels.set([180, 50, 50, 255], (w + 2) * 4);
  assert.equal(isEmptyCapture(pixels, w, h), false);
  pixels.fill(255);
  pixels[w * h * 2] = 0;
  assert.equal(isEmptyCapture(pixels, w, h), false);
});

test("rejects short verification messages on light or dark backgrounds", () => {
  const width = 180;
  const height = 96;
  for (const [background, foreground] of [[255, 45], [25, 225]]) {
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      const x = (i / 4) % width;
      const y = Math.floor(i / 4 / width);
      const text = x >= 65 && x < 115 && (y === 81 || y === 82 || y === 88);
      const color = text ? foreground : background;
      pixels.set([color, color, color, 255], i);
    }
    assert.equal(isEmptyCapture(pixels, width, height), false);
    assert.equal(isUnusableCapture(pixels, width, height), true);

    // Keep sparse artwork with colored detail or content in more than one region.
    pixels.set([180, 50, 50, 255], (82 * width + 80) * 4);
    assert.equal(isUnusableCapture(pixels, width, height), false);
    pixels.set([foreground, foreground, foreground, 255], (82 * width + 80) * 4);
    pixels.set([foreground, foreground, foreground, 255], (6 * width + 12) * 4);
    assert.equal(isUnusableCapture(pixels, width, height), false);
  }
});
