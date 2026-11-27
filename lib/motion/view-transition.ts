/**
 * Card -> detail shared-element morph using the same-document View Transitions API.
 *
 * The morph only explains *where the detail came from*. It is skipped whenever it could get
 * in the way: keyboard activation (Enter on a focused card), modified clicks (new tab/window),
 * reduced motion, or browsers without `document.startViewTransition`. Any key or pointer press
 * during the morph finishes it immediately, so navigation is never blocked by animation.
 */

export const TOOL_HERO_TRANSITION_NAME = "tool-hero";
export const TOOL_HERO_ATTR = "data-tool-hero";
const ACTIVE_FLAG = "toolHeroTransition";
/** Upper bound we hold the old frame while the detail hero mounts (cached data is usually ~1 frame). */
const MAX_WAIT_MS = 320;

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
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return false;
  return true;
}

export function isHeroTransitionActive(): boolean {
  return typeof document !== "undefined" && Boolean(document.documentElement.dataset[ACTIVE_FLAG]);
}

function waitForHero(toolId: string, timeoutMs: number): Promise<void> {
  const selector = `[${TOOL_HERO_ATTR}="${CSS.escape(toolId)}"]`;
  return new Promise((resolve) => {
    const start = performance.now();
    const tick = () => {
      if (document.querySelector(selector) || performance.now() - start >= timeoutMs) {
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    tick();
  });
}

export function morphToDetail(
  navigate: () => void,
  source: HTMLElement,
  toolId: string
): void {
  const root = document.documentElement;
  source.style.viewTransitionName = TOOL_HERO_TRANSITION_NAME;
  root.dataset[ACTIVE_FLAG] = "1";

  let transition: ViewTransition;
  try {
    transition = document.startViewTransition(async () => {
      source.style.viewTransitionName = "";
      navigate();
      await waitForHero(toolId, MAX_WAIT_MS);
    });
  } catch {
    source.style.viewTransitionName = "";
    delete root.dataset[ACTIVE_FLAG];
    navigate();
    return;
  }

  const skip = () => transition.skipTransition();
  window.addEventListener("keydown", skip, { once: true });
  window.addEventListener("pointerdown", skip, { once: true });

  transition.finished
    .catch(() => undefined)
    .finally(() => {
      window.removeEventListener("keydown", skip);
      window.removeEventListener("pointerdown", skip);
      source.style.viewTransitionName = "";
      delete root.dataset[ACTIVE_FLAG];
    });
}
