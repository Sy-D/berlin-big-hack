const query = "(prefers-reduced-motion: reduce)";

/** Read once per use: motion that starts later checks again. */
export function prefersReducedMotion() {
  return matchMedia(query).matches;
}

/**
 * A ref callback: the element's children rise out of a blur, one after the other, the first time the element scrolls
 * into view (deindeutschland's `.enter`; the rules are in base.css). Only elements still below the fold are hidden
 * first, so nothing on screen at load blinks, and reduced motion leaves everything in place.
 */
export function reveal(element: HTMLElement | null) {
  if (!element || prefersReducedMotion()) return;
  if (element.getBoundingClientRect().top < window.innerHeight) return;
  element.dataset.reveal = "armed";
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      element.dataset.reveal = "in";
      observer.disconnect();
    },
    // The root reaches far above the screen, so an element jumped past (End, an anchor) still counts as seen.
    { rootMargin: "100000px 0px -10% 0px" },
  );
  observer.observe(element);
  return () => {
    observer.disconnect();
    delete element.dataset.reveal;
  };
}
