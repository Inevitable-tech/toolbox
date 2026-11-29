export const SINGLE_LINE_HEIGHT_PX = 26;
export const BULK_EMPTY_MIN_HEIGHT_PX = 52;
export const DESKTOP_MAX_TEXTAREA_HEIGHT_PX = 168;
export const MOBILE_MAX_TEXTAREA_HEIGHT_PX = 140;

/** Tallest the search textarea may grow before it scrolls, scaled to the viewport. */
export function computeTextareaMaxHeight(
  viewportWidth: number,
  viewportHeight: number
): number {
  const isMobile = Number.isFinite(viewportWidth) && viewportWidth > 0 && viewportWidth < 640;
  const baseCap = isMobile
    ? MOBILE_MAX_TEXTAREA_HEIGHT_PX
    : DESKTOP_MAX_TEXTAREA_HEIGHT_PX;

  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0) {
    return baseCap;
  }

  const ratio = isMobile ? 0.24 : 0.28;
  const floor = isMobile ? 104 : 120;
  return Math.min(baseCap, Math.max(floor, Math.floor(viewportHeight * ratio)));
}
