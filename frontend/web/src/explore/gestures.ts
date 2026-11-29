import { type RefObject, useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";

const REDUCED = "(prefers-reduced-motion: reduce)";

export function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const query = matchMedia(REDUCED);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => matchMedia(REDUCED).matches,
  );
}

/** The time (performance.now) until which zoom gestures are ignored. One per page, shared by its 3D layers. */
export type ZoomLock = RefObject<number>;

export function useZoomLock(): ZoomLock {
  return useRef(0);
}

/** How far a wheel or trackpad has to travel, in pixels, before the view steps one level. */
const WHEEL_STEP = 90;
/** How far two fingers have to spread (or pinch) before the view steps one level. */
const PINCH_IN = 1.3;
const PINCH_OUT = 1 / PINCH_IN;

/**
 * Wheel, trackpad pinch (a wheel event with ctrlKey) and two-finger pinch on a 3D stage, turned into steps of one
 * level. After a step every stage sharing `lock` ignores further input for `cooldownMs`, so one flick does not skip
 * levels, even when its trailing inertia lands on the layer that just appeared.
 */
export function useZoomGesture(
  ref: RefObject<HTMLElement | null>,
  onStep: (direction: 1 | -1) => void,
  cooldownMs: number,
  lock: ZoomLock,
) {
  const step = useEffectEvent(onStep);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    let travelled = 0;
    let lastWheel = 0;
    const pointers = new Map<number, { x: number; y: number }>();
    let spreadAtStart = 0;

    const fire = (direction: 1 | -1) => {
      const now = performance.now();
      if (now < lock.current) return;
      lock.current = now + cooldownMs;
      step(direction);
    };
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.timeStamp - lastWheel > 250) travelled = 0;
      lastWheel = event.timeStamp;
      const lines = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      travelled += event.deltaY * lines * (event.ctrlKey ? 4 : 1);
      if (Math.abs(travelled) < WHEEL_STEP) return;
      fire(travelled < 0 ? 1 : -1);
      travelled = 0;
    };
    const handleDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size === 2) spreadAtStart = spread();
    };
    const handleMove = (event: PointerEvent) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pointers.size !== 2 || spreadAtStart === 0) return;
      const ratio = spread() / spreadAtStart;
      if (ratio > PINCH_IN || ratio < PINCH_OUT) {
        fire(ratio > 1 ? 1 : -1);
        spreadAtStart = spread();
      }
    };
    const handleUp = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      spreadAtStart = 0;
    };

    element.addEventListener("wheel", handleWheel, { passive: false });
    element.addEventListener("pointerdown", handleDown);
    element.addEventListener("pointermove", handleMove);
    for (const type of ["pointerup", "pointercancel"] as const) {
      element.addEventListener(type, handleUp);
    }
    return () => {
      element.removeEventListener("wheel", handleWheel);
      element.removeEventListener("pointerdown", handleDown);
      element.removeEventListener("pointermove", handleMove);
      for (const type of ["pointerup", "pointercancel"] as const) {
        element.removeEventListener(type, handleUp);
      }
    };
  }, [ref, cooldownMs, lock]);
}
