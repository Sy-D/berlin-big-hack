import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  type MarkStatus,
  MARK_STATUSES,
  type Part,
  partKey,
  partName,
  partsOfUnit,
  STATUS_LABEL,
  UNIT_IDS,
} from "./parts";
import type { SceneView, SplitScene } from "./scene";
import styles from "./landing.module.css";

let webgl: boolean | undefined;
function supportsWebGL() {
  webgl ??= document.createElement("canvas").getContext("webgl2") !== null;
  return webgl;
}

interface ModelPanelProps {
  readonly view: SceneView;
  /** The unit whose parts the list shows. */
  readonly selectedUnitId: string;
  readonly status: MarkStatus;
  readonly onStatusChange: (status: MarkStatus) => void;
  readonly onSelectUnit: (unitId: string) => void;
  readonly onToggle: (part: Part) => void;
  /** A click or tap on the model. */
  readonly onPick: (part: Part) => void;
  readonly onShowBuilding: () => void;
}

/**
 * The building and its parts. The canvas is one way in; the list beside it marks the same parts from the keyboard.
 * Without WebGL 2 the list stays and a still stands in for the model.
 */
export function ModelPanel({
  view,
  selectedUnitId,
  status,
  onStatusChange,
  onSelectUnit,
  onToggle,
  onPick,
  onShowBuilding,
}: ModelPanelProps) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [immersive] = useState(supportsWebGL);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SplitScene | null>(null);
  const handlePick = useEffectEvent(onPick);
  const showView = useEffectEvent((scene: SplitScene) => scene.update(view));

  useEffect(() => {
    const canvas = canvasRef.current;
    const labelBox = labelsRef.current;
    if (!immersive || !canvas || !labelBox) return;
    let cancelled = false;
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
      if (part) handlePick(part);
    };
    const handleMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      canvas.style.cursor = point(event) ? "pointer" : "";
    };
    canvas.addEventListener("click", handleClick);
    canvas.addEventListener("pointermove", handleMove);

    void import("./scene")
      .then(({ createSplitScene }) => createSplitScene(canvas, labels))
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
  }, [immersive]);

  useEffect(() => {
    sceneRef.current?.update(view);
  }, [view]);

  const marked = new Map(view.marks.map((mark) => [partKey(mark.part), mark]));
  const showModel = immersive && !failed;
  const focused = view.focusUnitId !== null;

  return (
    <section
      className={styles.model}
      aria-label="The building"
      data-ready={ready || undefined}
      data-fallback={showModel ? undefined : true}
    >
      <div className={styles.stage}>
        {showModel ? (
          <>
            <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
            <div ref={labelsRef} className={styles.labels} aria-hidden="true">
              {UNIT_IDS.map((unitId) => {
                const role = view.litUnits.find((unit) => unit.unitId === unitId)?.role;
                return (
                  <p key={unitId} className={styles.label} data-unit={unitId} data-role={role}>
                    Unit {unitId}
                    {role === "source" ? <span>likely source</span> : null}
                    {role === "check" ? <span>check ceiling</span> : null}
                  </p>
                );
              })}
            </div>
          </>
        ) : (
          <img
            className={styles.still}
            src="/proto/landing-prompt-neon/building-riser.png"
            alt="The demo building with Units 4 and 7 on the shared hot-water riser"
            decoding="async"
          />
        )}
        <p className={styles.hint} aria-hidden="true">
          {focused
            ? "Tap what needs fixing. Tap it again to clear it."
            : "Tap an apartment to look inside."}
        </p>
        {showModel ? (
          <button
            type="button"
            className={styles.zoom}
            onClick={focused ? onShowBuilding : () => onSelectUnit(selectedUnitId)}
          >
            {focused ? "Show the whole building" : `Look inside Unit ${selectedUnitId}`}
          </button>
        ) : null}
      </div>

      <div className={styles.controls}>
        <div className={styles.controlRow}>
          <label className={styles.unitPicker}>
            <span>Apartment</span>
            <select
              value={selectedUnitId}
              onChange={(event) => onSelectUnit(event.target.value)}
              className={styles.select}
            >
              {UNIT_IDS.map((unitId) => (
                <option key={unitId} value={unitId}>
                  Unit {unitId}
                </option>
              ))}
            </select>
          </label>
          <fieldset className={styles.statusPicker}>
            <legend className={styles.srOnly}>Mark as</legend>
            {MARK_STATUSES.map((option) => (
              <label key={option} className={styles.statusOption} data-status={option}>
                <input
                  type="radio"
                  name="mark-status"
                  value={option}
                  checked={status === option}
                  onChange={() => onStatusChange(option)}
                />
                <span>{STATUS_LABEL[option]}</span>
              </label>
            ))}
          </fieldset>
        </div>
        <ul className={styles.partList} aria-label={`Parts of Unit ${selectedUnitId}`}>
          {partsOfUnit(selectedUnitId).map((part) => {
            const mark = marked.get(partKey(part));
            const [shown, rest] = partName(part);
            return (
              <li key={partKey(part)}>
                <button
                  type="button"
                  className={styles.partToggle}
                  aria-pressed={mark !== undefined}
                  data-status={mark?.status}
                  onClick={() => onToggle(part)}
                >
                  <span className={styles.dot} aria-hidden="true" />
                  {shown}
                  {rest ? <span className={styles.srOnly}>{rest}</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
