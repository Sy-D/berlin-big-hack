import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { SceneView, SplitScene } from "@/landing/scene";
import type { HausmeisterBuilding } from "./buildings-layout";
import type { Lighting } from "./overlay";
import styles from "./hausmeister.module.css";

let webgl: boolean | undefined;
function supportsWebGL() {
  webgl ??= document.createElement("canvas").getContext("webgl2") !== null;
  return webgl;
}

interface BuildingViewProps {
  readonly building: HausmeisterBuilding;
  readonly lighting: Lighting;
  readonly counts: ReadonlyMap<string, number>;
  readonly focusUnitId: string | null;
  readonly reducedMotion: boolean;
  readonly onPickUnit: (unitId: string) => void;
}

/**
 * One building of the Hausmeister, drawn with the landing page's scene (the same apartment model and glows), lit by
 * the live tickets. Without WebGL 2 the flat list beside it does the same job.
 */
export function BuildingView({
  building,
  lighting,
  counts,
  focusUnitId,
  reducedMotion,
  onPickUnit,
}: BuildingViewProps) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [immersive] = useState(supportsWebGL);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SplitScene | null>(null);
  const view: SceneView = { ...lighting, focusUnitId, reducedMotion };
  const handlePick = useEffectEvent(onPickUnit);
  const showView = useEffectEvent((scene: SplitScene) => scene.update(view));

  useEffect(() => {
    const canvas = canvasRef.current;
    const labelBox = labelsRef.current;
    if (!immersive || !canvas || !labelBox) return;
    let cancelled = false;
    setReady(false);
    const labels = new Map(
      Array.from(labelBox.querySelectorAll<HTMLElement>("[data-unit]"), (label) => [
        label.dataset.unit ?? "",
        label,
      ]),
    );
    const observer = new ResizeObserver(() => sceneRef.current?.resize());
    observer.observe(canvas);
    const point = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return sceneRef.current?.pick(event.clientX - rect.left, event.clientY - rect.top) ?? null;
    };
    const handleClick = (event: MouseEvent) => {
      const part = point(event);
      if (part) handlePick(part.unitId);
    };
    const handleMove = (event: PointerEvent) => {
      if (event.pointerType === "mouse") canvas.style.cursor = point(event) ? "pointer" : "";
    };
    canvas.addEventListener("click", handleClick);
    canvas.addEventListener("pointermove", handleMove);
    void import("@/landing/scene")
      .then(({ createSplitScene }) => createSplitScene(canvas, labels, building))
      .then(
        (created) => {
          if (cancelled) return created.dispose();
          sceneRef.current = created;
          showView(created);
          setReady(true);
        },
        () => {
          if (!cancelled) setFailed(true);
        },
      );
    return () => {
      cancelled = true;
      observer.disconnect();
      canvas.removeEventListener("click", handleClick);
      canvas.removeEventListener("pointermove", handleMove);
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [immersive, building]);

  useEffect(() => {
    sceneRef.current?.update(view);
  });

  const roles = new Map(lighting.litUnits.map((unit) => [unit.unitId, unit.role]));
  const severity = new Map(lighting.marks.map((mark) => [mark.part.unitId, mark.status]));
  const showModel = immersive && !failed;
  return (
    <section
      className={styles.model}
      aria-label={`3D view of ${building.name}`}
      data-ready={ready || undefined}
    >
      {showModel ? (
        <>
          <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
          <div ref={labelsRef} className={styles.labels} aria-hidden="true">
            {building.units.map((unit) => (
              <p
                key={unit.id}
                className={styles.label}
                data-unit={unit.id}
                data-role={roles.get(unit.id)}
                data-severity={severity.get(unit.id)}
              >
                {unit.label}
                {counts.get(unit.id) ? <span>{counts.get(unit.id)} open</span> : null}
              </p>
            ))}
          </div>
        </>
      ) : (
        <p className={styles.fallback}>
          The 3D view needs WebGL 2. The flat list shows the same tickets.
        </p>
      )}
      <p className={styles.legend} aria-hidden="true">
        <span data-severity="broken">blocked or urgent</span>
        <span data-severity="attention">open</span>
        {building.riserUnitIds.length ? (
          <span data-severity="riser">shared riser (assumed)</span>
        ) : null}
      </p>
    </section>
  );
}
