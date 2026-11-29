import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { CloseupScene } from "./closeup-scene";
import { useZoomGesture, type ZoomLock } from "./gestures";
import { loadBuildingScene, type Part, type SceneView, type SplitScene } from "./landing";
import { depth, type ExploreState, floorName } from "./levels";
import styles from "./explore.module.css";

interface LayerProps {
  readonly state: ExploreState;
  readonly reducedMotion: boolean;
  readonly onStep: (direction: 1 | -1) => void;
  readonly zoomLock: ZoomLock;
}

/** Shown, hidden behind the camera (we zoomed past it) or hidden ahead of it (we zoomed out of it). */
export function layerProps(shown: boolean, deeperThanCamera: boolean) {
  return {
    "data-shown": shown,
    "data-away": shown ? undefined : deeperThanCamera ? "deeper" : "shallower",
    inert: !shown,
  } as const;
}

/**
 * Levels 3 and 2: the landing page's building scene, imported as it is. The whole building with one unit lit, or the
 * camera inside one unit with the floors above stepped aside. A tap picks a unit, or a fitting inside the open unit.
 */
export function BuildingLayer({
  state,
  reducedMotion,
  onStep,
  zoomLock,
  onPick,
  onFailed,
}: LayerProps & { readonly onPick: (part: Part) => void; readonly onFailed: () => void }) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hoverRef = useRef<HTMLParagraphElement | null>(null);
  const sceneRef = useRef<SplitScene | null>(null);
  const [ready, setReady] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const level = depth(state.level);
  const shown = state.level === "building" || state.level === "apartment";
  const view: SceneView = {
    marks: [],
    litUnits:
      state.level === "building" ? [{ unitId: hovered ?? state.unitId, role: "affected" }] : [],
    riserLit: false,
    focusUnitId: level >= depth("apartment") ? state.unitId : null,
    reducedMotion,
  };
  const showView = useEffectEvent((scene: SplitScene) => scene.update(view));
  const pick = useEffectEvent(onPick);
  const fail = useEffectEvent(onFailed);
  useZoomGesture(layerRef, onStep, reducedMotion ? 250 : 700, zoomLock);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    const observer = new ResizeObserver(() => sceneRef.current?.resize());
    observer.observe(canvas);
    const at = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return sceneRef.current?.pick(event.clientX - rect.left, event.clientY - rect.top) ?? null;
    };
    const handleClick = (event: MouseEvent) => {
      const part = at(event);
      if (part) pick(part);
    };
    const handleMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      const part = at(event);
      canvas.style.cursor = part ? "pointer" : "";
      const hover = hoverRef.current;
      if (hover) {
        const rect = canvas.getBoundingClientRect();
        hover.style.transform = `translate3d(${event.clientX - rect.left + 14}px,${event.clientY - rect.top + 14}px,0)`;
      }
      setHovered(part?.kind === "unit" ? part.unitId : null);
    };
    const handleLeave = () => setHovered(null);
    canvas.addEventListener("click", handleClick);
    canvas.addEventListener("pointermove", handleMove);
    canvas.addEventListener("pointerleave", handleLeave);

    void loadBuildingScene()
      .then(({ createSplitScene }) => createSplitScene(canvas, new Map()))
      .then(
        (created) => {
          if (cancelled) {
            created.dispose();
            return;
          }
          sceneRef.current = created;
          showView(created);
          setReady(true);
        },
        () => {
          if (!cancelled) fail();
        },
      );
    return () => {
      cancelled = true;
      observer.disconnect();
      canvas.removeEventListener("click", handleClick);
      canvas.removeEventListener("pointermove", handleMove);
      canvas.removeEventListener("pointerleave", handleLeave);
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, []);

  useEffect(() => {
    sceneRef.current?.update(view);
  }, [view]);

  const hoverUnit = state.level === "building" ? hovered : null;
  return (
    <div
      ref={layerRef}
      className={`${styles.layer} ${styles.scene}`}
      data-ready={ready || undefined}
      data-testid="building-layer"
      {...layerProps(shown, level < depth("building"))}
    >
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      <p
        ref={hoverRef}
        className={styles.pointerCard}
        data-visible={hoverUnit !== null || undefined}
        aria-hidden="true"
      >
        <strong>Unit {hoverUnit}</strong>
        <span>{hoverUnit ? floorName(hoverUnit) : ""}</span>
      </p>
    </div>
  );
}

/** Level 1: the close-up of one fitting. Loads the first time a guest zooms this far in. */
export function CloseupLayer({ state, reducedMotion, onStep, zoomLock }: LayerProps) {
  const layerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sceneRef = useRef<CloseupScene | null>(null);
  const shown = state.level === "object";
  const [wanted, setWanted] = useState(shown);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const show = useEffectEvent((scene: CloseupScene) =>
    scene.show(state.unitId, state.fitting, reducedMotion),
  );
  useZoomGesture(layerRef, onStep, reducedMotion ? 250 : 700, zoomLock);
  if (shown && !wanted) setWanted(true);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!wanted || !canvas) return;
    let cancelled = false;
    const observer = new ResizeObserver(() => sceneRef.current?.resize());
    observer.observe(canvas);
    void import("./closeup-scene")
      .then(({ createCloseupScene }) => createCloseupScene(canvas))
      .then(
        (created) => {
          if (cancelled) {
            created.dispose();
            return;
          }
          sceneRef.current = created;
          created.resize();
          show(created);
          setReady(true);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    return () => {
      cancelled = true;
      observer.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [wanted]);

  useEffect(() => {
    if (shown && sceneRef.current) show(sceneRef.current);
  }, [shown, state.unitId, state.fitting]);

  return (
    <div
      ref={layerRef}
      className={`${styles.layer} ${styles.scene}`}
      data-ready={ready || undefined}
      data-testid="closeup-layer"
      data-fallback={failed || undefined}
      {...layerProps(shown, true)}
    >
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
    </div>
  );
}
