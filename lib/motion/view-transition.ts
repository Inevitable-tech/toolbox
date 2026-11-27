/**
 * Card -> detail shared-element morph using the same-document View Transitions API.
 *
 * The morph only explains *where the detail came from*; navigation must never wait on it.
 *
 * - Only the banner artwork is named (`[data-hero-art]`), never title/chip overlays, so text
 *   does not stretch or ghost during flight.
 * - While a native view transition's update callback is pending the browser pauses rendering,
 *   which also suspends requestAnimationFrame. Nothing here depends on rAF: the hero is detected
 *   with a MutationObserver and every wait is bounded by wall-clock `setTimeout`.
 * - Navigation is guaranteed by a wall-clock watchdog: if the browser has not invoked the update
 *   callback within FREEZE_BUDGET_MS (e.g. it is waiting for a frame that never comes), we
 *   navigate directly and skip the transition.
 * - The frozen frame is bounded by FREEZE_BUDGET_MS measured from the click. If the detail hero is
 *   not in the DOM by then (cold cache, slow API, error state) the transition proceeds without it
 *   and the card art fades out with the page.
 * - Skipped entirely for keyboard activation, modified clicks, reduced motion, offline, hidden documents
 *   and browsers without `document.startViewTransition`. Any key, pointer press, Back/Forward or
 *   page hide during the morph finishes it immediately.
 */

export const TOOL_HERO_TRANSITION_NAME = "tool-hero";
export const TOOL_HERO_ART_ATTR = "data-hero-art";
const ACTIVE_FLAG = "toolHeroTransition";
/**
 * Hard wall-clock budget, measured from the click, for holding the frozen old frame.
 * Covers both "browser has not called the update callback yet" and "detail hero not mounted yet".
 */
export const FREEZE_BUDGET_MS = 64;

interface ClickLike {
  defaultPrevented: boolean;
  button: number;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  detail: number;
}

export function shouldMorphToDetail(event: ClickLike): boolean {
  if (typeof document === "undefined" || typeof window === "undefined") return false;
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  // detail === 0 means keyboard/AT activation: navigate instantly, no motion.
  if (event.detail === 0) return false;
  if (typeof document.startViewTransition !== "function") return false;
  if (document.visibilityState !== "visible") return false;
  // Offline navigations depend on cached route data; never put a freeze in front of that path.
  if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  return true;
}

export function isHeroTransitionActive(): boolean {
  return typeof document !== "undefined" && Boolean(document.documentElement.dataset[ACTIVE_FLAG]);
}

function heroSelector(toolId: string): string {
  return `[${TOOL_HERO_ART_ATTR}="${CSS.escape(toolId)}"]`;
}

/**
 * Resolves when the detail hero exists, the wall-clock bound passes, or `signal` aborts
 * (the transition was skipped). Never uses rAF.
 */
function waitForHero(toolId: string, timeoutMs: number, signal: AbortSignal): Promise<boolean> {
  const selector = heroSelector(toolId);
  return new Promise((resolve) => {
    if (document.querySelector(selector)) {
      resolve(true);
      return;
    }
    if (signal.aborted) {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (found: boolean) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      window.clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      resolve(found);
    };
    const onAbort = () => finish(false);
    signal.addEventListener("abort", onAbort, { once: true });
    const observer = new MutationObserver(() => {
      if (document.querySelector(selector)) finish(true);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    const timer = window.setTimeout(() => finish(Boolean(document.querySelector(selector))), timeoutMs);
  });
}

export function morphToDetail(navigate: () => void, card: HTMLElement, toolId: string): void {
  const art = card.querySelector<HTMLElement>(`[${TOOL_HERO_ART_ATTR}]`);
  if (!art) {
    navigate();
    return;
  }

  const root = document.documentElement;
  const clickedAt = performance.now();
  const remaining = () => Math.max(0, FREEZE_BUDGET_MS - (performance.now() - clickedAt));
  // Aborted on skip: some engines (WebKit) keep rendering paused until the update callback
  // settles, so an interrupted morph must release the frame immediately, not at the budget.
  const release = new AbortController();
  let navigated = false;
  const navigateOnce = () => {
    if (navigated) return;
    navigated = true;
    navigate();
  };

  art.style.viewTransitionName = TOOL_HERO_TRANSITION_NAME;
  root.dataset[ACTIVE_FLAG] = "1";

  let transition: ViewTransition;
  try {
    transition = document.startViewTransition(async () => {
      art.style.viewTransitionName = "";
      navigateOnce();
      // Cold/slow/error: without an incoming hero the card art keeps its UA fade-out.
      await waitForHero(toolId, remaining(), release.signal);
    });
  } catch {
    art.style.viewTransitionName = "";
    delete root.dataset[ACTIVE_FLAG];
    navigateOnce();
    return;
  }

  const skip = () => {
    release.abort();
    transition.skipTransition();
  };
  // Watchdog: navigation happens within the budget even if rendering never resumes.
  const watchdog = window.setTimeout(() => {
    if (navigated) return;
    navigateOnce();
    skip();
  }, FREEZE_BUDGET_MS);

  const listeners: Array<[EventTarget, string]> = [
    [window, "keydown"],
    [window, "pointerdown"],
    [window, "popstate"],
    [window, "pagehide"],
    [document, "visibilitychange"],
  ];
  // Capture phase so the frame is released before app handlers (e.g. Back re-rendering home) run.
  for (const [target, type] of listeners) {
    target.addEventListener(type, skip, { once: true, capture: true });
  }

  transition.finished
    .catch(() => undefined)
    .finally(() => {
      window.clearTimeout(watchdog);
      for (const [target, type] of listeners) {
        target.removeEventListener(type, skip, { capture: true });
      }
      art.style.viewTransitionName = "";
      delete root.dataset[ACTIVE_FLAG];
    });
}
