import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useZoomGesture, useZoomLock } from "@/explore/gestures";
import { depth, type ExploreEvent, type ExploreState, trail } from "@/explore/levels";
import { MapLayer } from "@/explore/map-layer";
import { PlaceButton } from "@/explore/place-button";
import {
  type BuildingId,
  buildingOf,
  buildingsIn,
  CITIES,
  formatReportTime,
} from "@/explore/places";
import { CloseupLayer, layerProps } from "@/explore/scene-layers";
import { TicketLine } from "@/explore/ticket-line";
import exploreStyles from "@/explore/explore.module.css";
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
  readonly exploreState: ExploreState;
  readonly onExplore: (event: ExploreEvent) => void;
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
 * The explorer and the building's parts. Zoom out from the building to the city map and globe, or in to an apartment
 * and its fittings. The canvas is one way in; the list below marks the same parts from the keyboard.
 */
export function ModelPanel({
  exploreState,
  onExplore,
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
  const [mapFailed, setMapFailed] = useState(false);
  const [immersive] = useState(supportsWebGL);
  const buildingLayerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SplitScene | null>(null);
  const crumbsRef = useRef<HTMLElement | null>(null);
  const enterRef = useRef<HTMLButtonElement | null>(null);
  const focusEnter = useRef(false);
  const zoomLock = useZoomLock();

  const handlePick = useEffectEvent(onPick);
  const showView = useEffectEvent((scene: SplitScene) => scene.update(view));
  const step = (direction: 1 | -1) => onExplore({ type: direction > 0 ? "zoomIn" : "zoomOut" });

  useZoomGesture(buildingLayerRef, step, view.reducedMotion ? 250 : 700, zoomLock);

  const onPickDot = (buildingId: BuildingId, viaKeyboard: boolean) => {
    focusEnter.current = viaKeyboard;
    onExplore({ type: "pick", buildingId });
  };

  const closePanel = () => {
    const dot = exploreState.picked;
    if (!dot) return false;
    onExplore({ type: "unpick" });
    document.querySelector<HTMLElement>(`[data-place="${dot}"]`)?.focus();
    return true;
  };

  const escapePanel = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && closePanel()) event.preventDefault();
  });

  useEffect(() => {
    if (exploreState.picked && focusEnter.current) enterRef.current?.focus();
    focusEnter.current = false;
  }, [exploreState.picked]);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => escapePanel(event);
    window.addEventListener("keydown", handleEscape, true);
    return () => window.removeEventListener("keydown", handleEscape, true);
  }, []);

  const crumbs = trail(exploreState);
  useEffect(() => {
    const nav = crumbsRef.current;
    if (nav) nav.scrollLeft = nav.scrollWidth;
  }, [crumbs.length]);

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
  const levelDepth = depth(exploreState.level);
  const inBuilding = exploreState.level === "building" || exploreState.level === "apartment";
  const onMap = levelDepth <= depth("city");
  const pickedBuilding = exploreState.picked ? buildingOf(exploreState.picked) : null;

  return (
    <section
      className={styles.model}
      aria-label="The building"
      data-ready={ready || undefined}
      data-fallback={showModel ? undefined : true}
      data-level={exploreState.level}
    >
      <div className={styles.panelBar}>
        <nav ref={crumbsRef} aria-label="Zoom level" className={exploreStyles.crumbs}>
          <ol>
            {crumbs.map((crumb, index) => (
              <li key={crumb.level}>
                {index === crumbs.length - 1 ? (
                  <span aria-current="location" className={exploreStyles.crumbHere}>
                    {crumb.name}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={exploreStyles.crumb}
                    onClick={() => onExplore({ type: "goTo", level: crumb.level })}
                  >
                    {crumb.name}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </nav>
      </div>

      <div className={styles.stage} data-level={exploreState.level}>
        <MapLayer
          state={exploreState}
          reducedMotion={view.reducedMotion}
          onSelectCity={(cityId) => onExplore({ type: "selectCity", cityId })}
          onSelectBuilding={(buildingId) => onExplore({ type: "selectBuilding", buildingId })}
          onPick={onPickDot}
          onGlobe={() => onExplore({ type: "goTo", level: "globe" })}
          onFailed={() => setMapFailed(true)}
        />

        <div
          ref={buildingLayerRef}
          className={exploreStyles.layer}
          {...layerProps(inBuilding, levelDepth < depth("building"))}
        >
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
              src="/landing/building-riser.webp"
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

        <CloseupLayer
          state={exploreState}
          reducedMotion={view.reducedMotion}
          onStep={step}
          zoomLock={zoomLock}
        />

        {pickedBuilding ? (
          <section
            className={exploreStyles.tray}
            aria-labelledby="split-panel-title"
            data-testid="building-panel"
          >
            <div className={exploreStyles.panelHead}>
              <h2 id="split-panel-title" className={exploreStyles.trayTitle}>
                {pickedBuilding.name} <span className={exploreStyles.trayKind}>Building</span>
              </h2>
              <button
                type="button"
                className={exploreStyles.close}
                aria-label="Close"
                aria-keyshortcuts="Escape"
                onClick={closePanel}
              >
                <span aria-hidden="true">×</span>
              </button>
            </div>
            <p className={exploreStyles.hint}>{pickedBuilding.address}</p>
            <TicketLine tickets={pickedBuilding.tickets} />
            <p className={exploreStyles.hint}>
              Last report {formatReportTime(pickedBuilding.lastReportAt)}
            </p>
            <ul className={exploreStyles.units} aria-label={`Units in ${pickedBuilding.name}`}>
              {UNIT_IDS.map((unitId) => (
                <li key={unitId}>Unit {unitId}</li>
              ))}
            </ul>
            <button
              ref={enterRef}
              type="button"
              className={exploreStyles.enter}
              onClick={() => onExplore({ type: "selectBuilding", buildingId: pickedBuilding.id })}
            >
              Enter building
            </button>
          </section>
        ) : mapFailed && onMap ? (
          <section className={exploreStyles.tray} aria-label="Places">
            <ul
              className={exploreStyles.choices}
              aria-label={exploreState.level === "globe" ? "Cities" : "Buildings"}
            >
              {exploreState.level === "globe"
                ? CITIES.map((city) => (
                    <li key={city.id}>
                      <PlaceButton
                        card={{ kind: "city", city }}
                        className={exploreStyles.choice}
                        onPress={() => onExplore({ type: "selectCity", cityId: city.id })}
                      >
                        {city.name}
                      </PlaceButton>
                    </li>
                  ))
                : buildingsIn(exploreState.cityId).map((building) => (
                    <li key={building.id}>
                      <PlaceButton
                        card={{ kind: "building", building }}
                        className={exploreStyles.choice}
                        onPress={() =>
                          onExplore({ type: "selectBuilding", buildingId: building.id })
                        }
                      >
                        {building.name}
                      </PlaceButton>
                    </li>
                  ))}
            </ul>
          </section>
        ) : null}

        <div className={exploreStyles.zoom} role="group" aria-label="Zoom">
          <button
            type="button"
            className={exploreStyles.zoomButton}
            aria-label="Zoom in"
            disabled={exploreState.level === "object"}
            onClick={() => step(1)}
          >
            <span aria-hidden="true">+</span>
          </button>
          <button
            type="button"
            className={exploreStyles.zoomButton}
            aria-label="Zoom out"
            disabled={exploreState.level === "globe"}
            onClick={() => step(-1)}
          >
            <span aria-hidden="true">−</span>
          </button>
        </div>
      </div>

      {onMap ? null : (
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
      )}
    </section>
  );
}
