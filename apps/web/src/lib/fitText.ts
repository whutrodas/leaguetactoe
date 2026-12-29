import { useLayoutEffect, type RefObject } from "react";

/** The smallest text the board's headers shrink to, in px. */
export const MIN_HEADER_PX = 7;

const overflows = (el: HTMLElement) =>
  el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;

/**
 * Shrinks an element's text half a pixel at a time until it fits its box, so a long label on a
 * small screen is never cut off. Starts again from the stylesheet's size, so text grows back when
 * there's room.
 */
export function shrinkToFit(el: HTMLElement, minPx = MIN_HEADER_PX): void {
  el.style.fontSize = "";
  let size = parseFloat(getComputedStyle(el).fontSize);
  while (overflows(el) && size - 0.5 >= minPx) {
    size -= 0.5;
    el.style.fontSize = `${size}px`;
  }
}

/** Keeps every element matching `selector` inside `container` fitted, also after a resize. */
export function useShrinkToFit(
  container: RefObject<HTMLElement | null>,
  selector: string,
  key: string,
): void {
  useLayoutEffect(() => {
    const root = container.current;
    if (!root) return;
    const fit = () => root.querySelectorAll<HTMLElement>(selector).forEach((el) => shrinkToFit(el));
    fit();
    // Fonts load after the first paint and change how much room the text takes.
    void document.fonts?.ready.then(fit);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(root);
    return () => observer.disconnect();
  }, [container, selector, key]);
}
