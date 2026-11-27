import assert from "node:assert/strict";
import test from "node:test";
import {
  BULK_EMPTY_MIN_HEIGHT_PX,
  DESKTOP_MAX_TEXTAREA_HEIGHT_PX,
  MOBILE_MAX_TEXTAREA_HEIGHT_PX,
  SINGLE_LINE_HEIGHT_PX,
  computeAvailableSingleRowWidth,
  computeCaretScrollTop,
  computeExpandedTextareaHeight,
  computeTextareaMaxHeight,
  effectiveSingleRowActionsWidth,
  isUrlInProgress,
  resolveSearchBarExpanded,
} from "../lib/search-bar-layout.ts";

test("computeAvailableSingleRowWidth accounts for left icon, actions, and column gaps", () => {
  // Desktop pill (476px - 30px padding = 446px content), 18px icon, 150px actions, 12px gap
  const desktopWithCta = computeAvailableSingleRowWidth({
    contentWidth: 446,
    leftSlotWidth: 18,
    actionsWidth: 150,
    columnGap: 12,
  });
  assert.equal(desktopWithCta, 446 - 30 - 162);

  // Mobile pill without right actions
  const mobileNoActions = computeAvailableSingleRowWidth({
    contentWidth: 310,
    leftSlotWidth: 18,
    actionsWidth: 0,
    columnGap: 10,
  });
  assert.equal(mobileNoActions, 310 - 28);

  // Guard invalid / zero widths cleanly
  assert.equal(
    computeAvailableSingleRowWidth({
      contentWidth: 0,
      leftSlotWidth: 18,
      actionsWidth: 100,
      columnGap: 12,
    }),
    0
  );
});

test("resolveSearchBarExpanded keeps short queries single-row and expands when actual available width is exceeded", () => {
  const available = 220;

  // Short query stays single-row
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: false,
      value: "https://www.blacksmith",
      forceMultiline: false,
      measuredTextWidth: 165,
      availableSingleRowWidth: available,
    }),
    false
  );

  // Exceeding actual available width (e.g. unbroken URL or CJK) expands
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: false,
      value: "https://www.blacksmith.shjdjdhdbdbdndjdbjdjdbdn",
      forceMultiline: false,
      measuredTextWidth: 340,
      availableSingleRowWidth: available,
    }),
    true
  );

  // Narrow mobile width where CTA shrinks available width expands earlier
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: false,
      value: "https://www.blacksmith",
      forceMultiline: false,
      measuredTextWidth: 165,
      availableSingleRowWidth: 140,
    }),
    true
  );

  // Explicit newline or bulk mode always expands
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: false,
      value: "line 1\nline 2",
      forceMultiline: false,
      measuredTextWidth: 40,
      availableSingleRowWidth: 400,
    }),
    true
  );
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: false,
      value: "",
      forceMultiline: true,
      measuredTextWidth: 0,
      availableSingleRowWidth: 400,
    }),
    true
  );
});

test("resolveSearchBarExpanded applies hysteresis so deleting collapses stably without boundary flicker", () => {
  const available = 220; // expandThreshold = 210, collapseThreshold = 192

  // Typing past expand threshold expands
  let expanded = resolveSearchBarExpanded({
    currentlyExpanded: false,
    value: "这是一段刚好超过单行宽度的中文查询",
    forceMultiline: false,
    measuredTextWidth: 212,
    availableSingleRowWidth: available,
  });
  assert.equal(expanded, true);

  // Deleting 1 character into the deadband (200px) stays expanded (no flicker)
  expanded = resolveSearchBarExpanded({
    currentlyExpanded: expanded,
    value: "这是一段刚好超过单行宽度的中文查",
    forceMultiline: false,
    measuredTextWidth: 200,
    availableSingleRowWidth: available,
  });
  assert.equal(expanded, true);

  // Deleting further below collapseThreshold (190px <= 192px) collapses stably
  expanded = resolveSearchBarExpanded({
    currentlyExpanded: expanded,
    value: "这是一段刚好超过单行宽度的中",
    forceMultiline: false,
    measuredTextWidth: 190,
    availableSingleRowWidth: available,
  });
  assert.equal(expanded, false);

  // Clearing to empty collapses immediately even if previously expanded
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: true,
      value: "",
      forceMultiline: false,
      measuredTextWidth: 0,
      availableSingleRowWidth: available,
    }),
    false
  );

  // Stale nativeWrapped signal cannot re-expand text that is safely below collapseThreshold
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: false,
      value: "中文",
      forceMultiline: false,
      measuredTextWidth: 32,
      availableSingleRowWidth: available,
      nativeWrapped: true,
    }),
    false
  );
});

test("resolveSearchBarExpanded preserves expanded state during IME composition and collapses once committed", () => {
  // While composing, do not prematurely collapse if pre-edit shrinks
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: true,
      value: "中文",
      forceMultiline: false,
      measuredTextWidth: 32,
      availableSingleRowWidth: 240,
      isComposing: true,
    }),
    true
  );

  // Once composition ends, short committed text collapses back to single-row pill
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: true,
      value: "中文",
      forceMultiline: false,
      measuredTextWidth: 32,
      availableSingleRowWidth: 240,
      isComposing: false,
    }),
    false
  );

  // Expanding during IME composition is still allowed when pre-edit exceeds width
  assert.equal(
    resolveSearchBarExpanded({
      currentlyExpanded: false,
      value: "zheshiyiduanhenchangdepinyinzifuchuan",
      forceMultiline: false,
      measuredTextWidth: 260,
      availableSingleRowWidth: 240,
      isComposing: true,
    }),
    true
  );
});

test("textarea height caps cleanly for very long input and keeps caret visible on mobile and desktop", () => {
  const mobileCap = computeTextareaMaxHeight(375, 667);
  const desktopCap = computeTextareaMaxHeight(1280, 800);
  assert.ok(mobileCap <= MOBILE_MAX_TEXTAREA_HEIGHT_PX && mobileCap >= 104);
  assert.equal(desktopCap, DESKTOP_MAX_TEXTAREA_HEIGHT_PX);

  // Single-row stays 26px non-scrollable
  assert.deepEqual(
    computeExpandedTextareaHeight({
      expanded: false,
      scrollHeight: 26,
      minHeight: SINGLE_LINE_HEIGHT_PX,
      maxHeight: desktopCap,
    }),
    { height: SINGLE_LINE_HEIGHT_PX, scrollable: false }
  );

  // Empty bulk mode keeps comfortable 2-line minHeight
  assert.deepEqual(
    computeExpandedTextareaHeight({
      expanded: true,
      scrollHeight: 26,
      minHeight: BULK_EMPTY_MIN_HEIGHT_PX,
      maxHeight: desktopCap,
    }),
    { height: BULK_EMPTY_MIN_HEIGHT_PX, scrollable: false }
  );

  // Very long text caps at maxHeight and enables internal scrolling
  assert.deepEqual(
    computeExpandedTextareaHeight({
      expanded: true,
      scrollHeight: 520,
      minHeight: SINGLE_LINE_HEIGHT_PX,
      maxHeight: desktopCap,
    }),
    { height: desktopCap, scrollable: true }
  );

  // Caret at end pins scrollTop to bottom
  assert.equal(
    computeCaretScrollTop({
      currentScrollTop: 0,
      clientHeight: 168,
      scrollHeight: 520,
      caretTop: 494,
      caretBottom: 520,
      atEnd: true,
    }),
    352
  );

  // Caret in middle below viewport scrolls just enough to reveal it
  assert.equal(
    computeCaretScrollTop({
      currentScrollTop: 20,
      clientHeight: 168,
      scrollHeight: 520,
      caretTop: 234,
      caretBottom: 260,
      atEnd: false,
    }),
    96
  );

  // Caret above viewport scrolls up to reveal it
  assert.equal(
    computeCaretScrollTop({
      currentScrollTop: 200,
      clientHeight: 168,
      scrollHeight: 520,
      caretTop: 52,
      caretBottom: 78,
      atEnd: false,
    }),
    48
  );

  // Caret already inside viewport preserves current scrollTop without jumping
  assert.equal(
    computeCaretScrollTop({
      currentScrollTop: 100,
      clientHeight: 168,
      scrollHeight: 520,
      caretTop: 130,
      caretBottom: 156,
      atEnd: false,
    }),
    100
  );
});

test("effectiveSingleRowActionsWidth prevents bounce when backspacing through invalid TLD segments of a URL", () => {
  assert.equal(isUrlInProgress("https://www.blacksmith.s"), true);
  assert.equal(isUrlInProgress("https://www.blacksmith."), true);
  assert.equal(isUrlInProgress("linear.app"), true);
  assert.equal(isUrlInProgress("访谈录音逐字稿"), false);

  // While deleting through https://www.blacksmith.s (CTA momentarily hidden), keep peak CTA width
  assert.equal(
    effectiveSingleRowActionsWidth({
      expanded: true,
      liveActionsWidth: 28,
      peakExpandedActionsWidth: 160,
      value: "https://www.blacksmith.s",
      hasSingleUrlAction: false,
    }),
    160
  );

  // Replacing with plain non-URL search immediately uses liveActionsWidth so it can collapse
  assert.equal(
    effectiveSingleRowActionsWidth({
      expanded: true,
      liveActionsWidth: 28,
      peakExpandedActionsWidth: 160,
      value: "访谈录音逐字稿",
      hasSingleUrlAction: false,
    }),
    28
  );
});
