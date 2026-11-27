import test from "node:test";
import assert from "node:assert/strict";
import { isEmptyCapture } from "../lib/screenshot-preview.ts";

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
