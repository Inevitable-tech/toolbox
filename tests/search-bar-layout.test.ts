import assert from "node:assert/strict";
import test from "node:test";
import {
  BULK_EMPTY_MIN_HEIGHT_PX,
  DESKTOP_MAX_TEXTAREA_HEIGHT_PX,
  MOBILE_MAX_TEXTAREA_HEIGHT_PX,
  SINGLE_LINE_HEIGHT_PX,
  computeTextareaMaxHeight,
} from "../lib/search-bar-layout.ts";

test("textarea cap stays within the per-device ceiling and above its floor", () => {
  const mobileCap = computeTextareaMaxHeight(375, 667);
  const desktopCap = computeTextareaMaxHeight(1280, 800);

  assert.ok(mobileCap <= MOBILE_MAX_TEXTAREA_HEIGHT_PX);
  assert.ok(mobileCap >= 104);
  assert.ok(desktopCap <= DESKTOP_MAX_TEXTAREA_HEIGHT_PX);
  assert.ok(desktopCap >= 120);
  assert.ok(mobileCap < desktopCap);
});

test("textarea cap shrinks on short viewports but never below the floor", () => {
  assert.equal(computeTextareaMaxHeight(1280, 300), 120);
  assert.equal(computeTextareaMaxHeight(375, 300), 104);
  assert.equal(computeTextareaMaxHeight(1280, 2000), DESKTOP_MAX_TEXTAREA_HEIGHT_PX);
});

test("textarea cap falls back to the device ceiling when the viewport is unknown", () => {
  assert.equal(computeTextareaMaxHeight(375, 0), MOBILE_MAX_TEXTAREA_HEIGHT_PX);
  assert.equal(computeTextareaMaxHeight(1280, Number.NaN), DESKTOP_MAX_TEXTAREA_HEIGHT_PX);
  assert.equal(computeTextareaMaxHeight(0, 800), DESKTOP_MAX_TEXTAREA_HEIGHT_PX);
});

test("bulk mode starts taller than a single line", () => {
  assert.ok(BULK_EMPTY_MIN_HEIGHT_PX > SINGLE_LINE_HEIGHT_PX);
  assert.ok(BULK_EMPTY_MIN_HEIGHT_PX < computeTextareaMaxHeight(375, 667));
});
