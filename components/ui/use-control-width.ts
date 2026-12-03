"use client";

import * as React from "react";

export function useControlWidth<T extends HTMLElement>(label: string | undefined) {
  const ref = React.useRef<T>(null);
  const previous = React.useRef<{ label: string; width: number; content: HTMLElement }>(null);
  const motion = React.useRef<Animation[]>([]);

  React.useLayoutEffect(() => {
    const control = ref.current;
    const content = control?.firstElementChild;
    if (label === undefined || !control || !(content instanceof HTMLElement)) return;
    const old = previous.current;
    const from = control.getBoundingClientRect().width;
    const wasAnimating = motion.current.some((animation) => animation.playState === "running");
    if (old?.label !== label) {
      for (const animation of motion.current) animation.cancel();
      motion.current = [];
    }
    const width = control.offsetWidth;
    if (old?.label === label && wasAnimating) return;
    previous.current = { label, width, content: content.cloneNode(true) as HTMLElement };
    if (!old || old.label === label || matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const timing = { duration: 240, easing: getComputedStyle(control).getPropertyValue("--ease-out").trim() };
    if (old.width !== width) {
      motion.current.push(control.animate(
        [{ width: `${wasAnimating ? from : old.width}px` }, { width: `${width}px` }],
        timing
      ));
    }
    old.content.setAttribute("aria-hidden", "true");
    old.content.classList.add("control-label-exit");
    control.append(old.content);
    const exit = old.content.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    motion.current.push(exit, content.animate([{ opacity: 0 }, { opacity: 1 }], timing));
    void exit.finished.catch(() => {}).then(() => old.content.remove());
  });

  return ref;
}
