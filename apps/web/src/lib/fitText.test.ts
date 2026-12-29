// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { shrinkToFit } from "./fitText.js";

/** A box 60px tall whose text takes 5 lines of 1.15 x the font size. */
function box(fontPx: number) {
  const el = document.createElement("div");
  const style = document.createElement("style");
  style.textContent = `div { font-size: ${fontPx}px; }`;
  document.head.replaceChildren(style);
  document.body.replaceChildren(el);
  Object.defineProperty(el, "clientHeight", { get: () => 60 });
  Object.defineProperty(el, "scrollHeight", {
    get: () => 5 * 1.15 * parseFloat(getComputedStyle(el).fontSize),
  });
  return el;
}

describe("shrinkToFit", () => {
  it("leaves text that fits at the stylesheet's size", () => {
    const el = box(10);
    shrinkToFit(el);
    expect(el.style.fontSize).toBe("");
  });

  it("shrinks text that overflows until it fits", () => {
    const el = box(12);
    shrinkToFit(el);
    expect(el.style.fontSize).toBe("10.5px");
  });

  it("stops at the smallest size", () => {
    const el = box(12);
    shrinkToFit(el, 11);
    expect(el.style.fontSize).toBe("11px");
  });
});
