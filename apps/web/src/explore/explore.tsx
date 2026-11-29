import { useEffect, useReducer, useRef, useState } from "react";
import { useReducedMotion, useZoomLock } from "./gestures";
import { type Part, partName, RISER_UNIT_IDS, UNIT_IDS, unitList } from "./landing";
import {
  depth,
  explore,
  type ExploreEvent,
  type ExploreState,
  type Fitting,
  fittingsOf,
  initialState,
  type Level,
  levelName,
  trail,
} from "./levels";
import { MapLayer } from "./map-layer";
import { PlaceButton } from "./place-button";
import { buildingsIn, CITIES } from "./places";
import { BuildingLayer, CloseupLayer } from "./scene-layers";
import styles from "./explore.module.css";

const LEVEL_KIND = {
  globe: "Globe",
  city: "City map",
  building: "Building",
  apartment: "Apartment",
  object: "Close-up",
} as const satisfies Record<Level, string>;

const HINT = {
  globe: "Pick a city, or zoom in.",
  city: "Pick a building, or zoom in on one.",
  building: "Tap an apartment to look inside.",
  apartment: "Tap a fitting for a close-up.",
} as const satisfies Record<Exclude<Level, "object">, string>;

function about(fitting: Fitting, unitId: string) {
  switch (fitting) {
    case "riser":
      return `The shared hot-water riser runs through ${unitList(RISER_UNIT_IDS)}. A fault here reaches all of them.`;
    case "stopcock":
      return `The stopcock shuts off the water in Unit ${unitId}.`;
    case "keyBox":
      return `The key box by the door of Unit ${unitId} holds the guest's key.`;
    case "frontDoor":
      return `The front door of Unit ${unitId}, the way in for guests and technicians.`;
  }
}

/** Keys that zoom, unless the guest is typing or holds a modifier (Ctrl and + zoom the browser). */
function zoomKey(event: KeyboardEvent): ExploreEvent | null {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  const target = event.target;
  if (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable]"))
    return null;
  if (event.key === "+" || event.key === "=") return { type: "zoomIn" };
  if (event.key === "-" || event.key === "_") return { type: "zoomOut" };
  return null;
}

/**
 * One continuous zoom from a single fitting out to the globe: close-up, apartment, building, city map, globe. The
 * breadcrumb, the zoom buttons, the + and - keys, the wheel, a trackpad pinch and a two-finger pinch all move it.
 */
export function ExplorePage() {
  const [state, dispatch] = useReducer(explore, initialState);
  const reducedMotion = useReducedMotion();
  const zoomLock = useZoomLock();
  const [mapFailed, setMapFailed] = useState(false);
  const [sceneFailed, setSceneFailed] = useState(false);
  const step = (direction: 1 | -1) => dispatch({ type: direction > 0 ? "zoomIn" : "zoomOut" });

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      const zoom = zoomKey(event);
      if (!zoom) return;
      event.preventDefault();
      dispatch(zoom);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  const pick = (part: Part) => {
    if (part.kind === "unit") {
      if (state.level === "building" || part.unitId !== state.unitId) {
        dispatch({ type: "selectUnit", unitId: part.unitId });
      }
      return;
    }
    if (state.level === "apartment") dispatch({ type: "selectFitting", fitting: part.kind });
  };

  const crumbs = trail(state);
  const name = levelName(state, state.level);
  const crumbsRef = useRef<HTMLElement | null>(null);
  // On a narrow screen the trail scrolls; keep the current level in view.
  useEffect(() => {
    const nav = crumbsRef.current;
    if (nav) nav.scrollLeft = nav.scrollWidth;
  }, [crumbs.length]);

  return (
    <div className={styles.page}>
      <header className={styles.bar}>
        <h1 className={styles.brand}>Spare Key</h1>
        <nav ref={crumbsRef} aria-label="Zoom level" className={styles.crumbs}>
          <ol>
            {crumbs.map((crumb, index) => (
              <li key={crumb.level}>
                {index === crumbs.length - 1 ? (
                  <span aria-current="location" className={styles.crumbHere}>
                    {crumb.name}
                  </span>
                ) : (
                  <button
                    type="button"
                    className={styles.crumb}
                    onClick={() => dispatch({ type: "goTo", level: crumb.level })}
                  >
                    {crumb.name}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </nav>
      </header>

      <main className={styles.stage} data-level={state.level} data-testid="explore-stage">
        <MapLayer
          state={state}
          reducedMotion={reducedMotion}
          onSelectCity={(cityId) => dispatch({ type: "selectCity", cityId })}
          onSelectBuilding={(buildingId) => dispatch({ type: "selectBuilding", buildingId })}
          onGlobe={() => dispatch({ type: "goTo", level: "globe" })}
          onFailed={() => setMapFailed(true)}
        />
        <BuildingLayer
          state={state}
          reducedMotion={reducedMotion}
          onStep={step}
          zoomLock={zoomLock}
          onPick={pick}
          onFailed={() => setSceneFailed(true)}
        />
        <CloseupLayer
          state={state}
          reducedMotion={reducedMotion}
          onStep={step}
          zoomLock={zoomLock}
        />

        <section className={styles.tray} aria-labelledby="explore-tray-title">
          <h2 id="explore-tray-title" className={styles.trayTitle}>
            {name} <span className={styles.trayKind}>{LEVEL_KIND[state.level]}</span>
          </h2>
          {state.level === "object" ? null : (
            <p className={styles.hint}>
              {sceneFailed && depth(state.level) >= depth("building")
                ? "The 3D view needs WebGL 2. The list below works without it."
                : HINT[state.level]}
            </p>
          )}
          <Choices state={state} mapFailed={mapFailed} dispatch={dispatch} />
        </section>

        <div className={styles.zoom} role="group" aria-label="Zoom">
          <button
            type="button"
            className={styles.zoomButton}
            aria-label="Zoom in"
            aria-keyshortcuts="+"
            disabled={state.level === "object"}
            onClick={() => step(1)}
          >
            <span aria-hidden="true">+</span>
          </button>
          <button
            type="button"
            className={styles.zoomButton}
            aria-label="Zoom out"
            aria-keyshortcuts="-"
            disabled={state.level === "globe"}
            onClick={() => step(-1)}
          >
            <span aria-hidden="true">−</span>
          </button>
        </div>
        <p role="status" className={styles.srOnly}>
          {name}, {LEVEL_KIND[state.level].toLowerCase()}
        </p>
      </main>
    </div>
  );
}

interface ChoicesProps {
  readonly state: ExploreState;
  readonly mapFailed: boolean;
  readonly dispatch: (event: ExploreEvent) => void;
}

/** The keyboard way in on the 3D levels, and on the map levels when the map cannot draw. */
function Choices({ state, mapFailed, dispatch }: ChoicesProps) {
  switch (state.level) {
    case "globe":
      if (!mapFailed) return null;
      return (
        <ul className={styles.choices} aria-label="Cities">
          {CITIES.map((city) => (
            <li key={city.id}>
              <PlaceButton
                card={{ kind: "city", city }}
                className={styles.choice}
                onPress={() => dispatch({ type: "selectCity", cityId: city.id })}
              >
                {city.name}
              </PlaceButton>
            </li>
          ))}
        </ul>
      );
    case "city":
      if (!mapFailed) return null;
      return (
        <ul className={styles.choices} aria-label="Buildings">
          {buildingsIn(state.cityId).map((building) => (
            <li key={building.id}>
              <PlaceButton
                card={{ kind: "building", building }}
                className={styles.choice}
                onPress={() => dispatch({ type: "selectBuilding", buildingId: building.id })}
              >
                {building.name}
              </PlaceButton>
            </li>
          ))}
        </ul>
      );
    case "building":
      return (
        <ul className={styles.choices} aria-label="Apartments">
          {UNIT_IDS.map((unitId) => (
            <li key={unitId}>
              <PlaceButton
                card={{ kind: "unit", unitId }}
                className={styles.choice}
                selected={unitId === state.unitId}
                onPress={() => dispatch({ type: "selectUnit", unitId })}
              >
                Unit {unitId}
              </PlaceButton>
            </li>
          ))}
        </ul>
      );
    case "apartment":
      return (
        <ul className={styles.choices} aria-label={`Fittings in Unit ${state.unitId}`}>
          {fittingsOf(state.unitId).map((fitting) => {
            const [shown, rest] = partName({ kind: fitting, unitId: state.unitId });
            return (
              <li key={fitting}>
                <button
                  type="button"
                  className={styles.choice}
                  data-selected={fitting === state.fitting || undefined}
                  onClick={() => dispatch({ type: "selectFitting", fitting })}
                >
                  {shown}
                  <span className={styles.srOnly}>{rest}</span>
                </button>
              </li>
            );
          })}
        </ul>
      );
    case "object":
      return <p className={styles.about}>{about(state.fitting, state.unitId)}</p>;
  }
}
