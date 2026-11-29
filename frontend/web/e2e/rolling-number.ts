import type { Locator } from "@playwright/test";

/** The digits a rolling number shows right now: the face of each reel that sits in the reel's window. */
export function shownDigits(container: Locator) {
  return container.evaluate((root) =>
    Array.from(root.querySelectorAll("[data-digit]"), (reel) => {
      const top = reel.getBoundingClientRect().top;
      const face = Array.from(reel.querySelectorAll(":scope > span > span")).find(
        (candidate) => Math.abs(candidate.getBoundingClientRect().top - top) < 1,
      );
      return face?.textContent ?? "?";
    }).join(""),
  );
}
