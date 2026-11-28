import { useEffect, useState, useSyncExternalStore } from "react";
import type { RefObject } from "react";
import type { Lighting, ViewName } from "./demo";
import type { Stage } from "./stage";

function useMedia(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
  );
}

export const useReducedMotion = () => useMedia("(prefers-reduced-motion: reduce)");
export const useFinePointer = () => useMedia("(hover: hover) and (pointer: fine)");
/** Phones and narrow windows keep the PNG stills and never download three.js or the GLB. */
const useWideScreen = () => useMedia("(min-width: 48rem)");

let pending: Promise<Stage | null> | undefined;

function loadStage() {
  // A failed chunk or model request leaves the page on its stills, which carry the same story.
  pending ??= import("./stage").then(({ createStage }) => createStage()).catch(() => null);
  return pending;
}

export type SceneState = "stills" | "loading" | "ready";

/** Loads the 3D stage on wide screens with WebGL2; resolves to null everywhere else. */
export function useStage() {
  const wide = useWideScreen();
  const [stage, setStage] = useState<Stage | null>(null);
  const [state, setState] = useState<SceneState>("stills");
  const capable = wide && "WebGL2RenderingContext" in window;

  useEffect(() => {
    if (!capable) return;
    let current = true;
    setState("loading");
    void loadStage().then((loaded) => {
      if (!current) return;
      setStage(loaded);
      setState(loaded ? "ready" : "stills");
    });
    return () => {
      current = false;
    };
  }, [capable]);

  return { stage: capable ? stage : null, state: capable ? state : "stills" };
}

/** Paints one view into a canvas on first layout and on every resize. `redraw` repaints on demand. */
export function useSceneCanvas(stage: Stage | null, view: ViewName, lighting: RefObject<Lighting>) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [painted, setPainted] = useState(false);

  useEffect(() => {
    if (!stage || !canvas) return;
    const observer = new ResizeObserver(() => {
      stage.draw(canvas, view, lighting.current);
      setPainted(true);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [stage, canvas, view, lighting]);

  const redraw = () => {
    if (stage && canvas) stage.draw(canvas, view, lighting.current);
  };
  return { ref: setCanvas, active: Boolean(stage), painted: Boolean(stage) && painted, redraw };
}

export type SceneCanvas = ReturnType<typeof useSceneCanvas>;
