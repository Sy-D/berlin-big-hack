import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PlaceButton } from "./place-button";
import { layerProps } from "./scene-layers";
import { depth, type ExploreState } from "./levels";
import type { MapScene, MapView } from "./map-scene";
import {
  BUILDINGS,
  type BuildingId,
  buildingOf,
  buildingsIn,
  CITIES,
  type CityId,
  cityOf,
  cityTickets,
  nearestBuilding,
  nearestCity,
  ticketStatus,
} from "./places";
import styles from "./explore.module.css";

/** Below this zoom the map is the globe level. MapLibre's globe flattens into a map above it. */
const GLOBE_ZOOM = 4.5;

/** A city dot grows with its buildings, in three steps. */
function sizeOf(buildings: number): 1 | 2 | 3 {
  return buildings >= 3 ? 3 : buildings === 2 ? 2 : 1;
}

function viewFor(state: ExploreState, narrow: boolean): MapView {
  switch (state.level) {
    case "globe":
      return { center: [12.8, 50.6], zoom: 2.7 };
    case "city":
      return { center: cityOf(state.cityId).centre, zoom: narrow ? 11.2 : 12 };
    default:
      // Under the 3D levels the map waits close over the building, so zooming out starts where the building stood.
      return { center: buildingOf(state.buildingId).position, zoom: 17, pitch: 55, bearing: -20 };
  }
}

interface MapLayerProps {
  readonly state: ExploreState;
  readonly reducedMotion: boolean;
  readonly onSelectCity: (cityId: CityId) => void;
  readonly onSelectBuilding: (buildingId: BuildingId) => void;
  /** A building dot was pressed: ring it and show its details. */
  readonly onPick: (buildingId: BuildingId, viaKeyboard: boolean) => void;
  readonly onGlobe: () => void;
  readonly onFailed: () => void;
}

/**
 * Levels 5 and 4: one MapLibre map with the globe projection. City dots on the globe, building dots on the city map,
 * with no text on the map. The dots are buttons in the tab order, each with a hover card. A city dot flies down to its
 * map; a building dot is picked, and the tray shows it. Zooming by hand past a threshold changes the level.
 */
export function MapLayer({
  state,
  reducedMotion,
  onSelectCity,
  onSelectBuilding,
  onPick,
  onGlobe,
  onFailed,
}: MapLayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<MapScene | null>(null);
  const [ready, setReady] = useState(false);
  const [hosts] = useState(
    () =>
      new Map<string, HTMLDivElement>(
        [...CITIES, ...BUILDINGS].map((place) => [place.id, document.createElement("div")]),
      ),
  );
  const shown = depth(state.level) <= depth("city");
  // The map loads the first time a guest zooms out to it, so it never competes with the building for the first paint.
  const [wanted, setWanted] = useState(shown);
  if (shown && !wanted) setWanted(true);
  const narrow = () => (containerRef.current?.clientWidth ?? 1024) < 640;

  const userZoom = useEffectEvent((zoom: number, centre: readonly [number, number]) => {
    if (state.level === "city" && zoom < GLOBE_ZOOM) onGlobe();
    if (state.level === "globe" && zoom >= GLOBE_ZOOM) onSelectCity(nearestCity(centre));
  });
  const pushIn = useEffectEvent((centre: readonly [number, number]) => {
    const building = state.level === "city" ? nearestBuilding(centre, 0.01) : undefined;
    if (building) onSelectBuilding(building);
  });
  // It starts over the building just left, then flies out to the level asked for.
  const initialView = useEffectEvent(() => viewFor({ ...state, level: "building" }, narrow()));
  const fail = useEffectEvent(onFailed);
  const move = useEffectEvent(() =>
    sceneRef.current?.show(viewFor(state, narrow()), reducedMotion),
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!wanted || !container) return;
    let cancelled = false;
    const removers: (() => void)[] = [];
    const observer = new ResizeObserver(() => sceneRef.current?.resize());
    observer.observe(container);
    void import("./map-scene")
      .then(({ createMapScene }) =>
        createMapScene(container, initialView(), {
          onUserZoom: userZoom,
          onPushIn: pushIn,
          onReady: () => {
            if (!cancelled) setReady(true);
          },
          // The style or the tile set did not load (the proxy's 502 or 503): the page lists the places instead.
          onFailed: () => {
            if (!cancelled) fail();
          },
        }),
      )
      .then(
        (created) => {
          if (cancelled) {
            created.dispose();
            return;
          }
          sceneRef.current = created;
          for (const city of CITIES) {
            const host = hosts.get(city.id);
            if (host) removers.push(created.place(host, city.centre));
          }
          for (const building of BUILDINGS) {
            const host = hosts.get(building.id);
            if (host) removers.push(created.place(host, building.position));
          }
          move();
        },
        () => {
          if (!cancelled) fail();
        },
      );
    return () => {
      cancelled = true;
      observer.disconnect();
      for (const remove of removers) remove();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [hosts, wanted]);

  // The camera moves when the level or the place changes, not on every render.
  useEffect(() => move(), [state.level, state.cityId, state.buildingId]);
  // Other dots show after a level change; nudge apart any that touch, before the camera moves again.
  useEffect(() => sceneRef.current?.spread(), [state.level, state.cityId, ready]);

  return (
    <div
      className={`${styles.layer} ${styles.map}`}
      data-testid="map-layer"
      data-ready={ready || undefined}
      {...layerProps(shown, false)}
    >
      <div ref={containerRef} className={styles.mapCanvas} />
      {CITIES.map((city) => {
        const host = hosts.get(city.id);
        if (!host || state.level !== "globe") return null;
        return createPortal(
          <PlaceButton
            card={{ kind: "city", city }}
            className={styles.dot}
            label={city.name}
            place={city.id}
            size={sizeOf(buildingsIn(city.id).length)}
            status={ticketStatus(cityTickets(city.id))}
            onPress={() => onSelectCity(city.id)}
          />,
          host,
          city.id,
        );
      })}
      {BUILDINGS.map((building) => {
        const host = hosts.get(building.id);
        if (!host || state.level !== "city" || building.cityId !== state.cityId) return null;
        return createPortal(
          <PlaceButton
            card={{ kind: "building", building }}
            className={styles.dot}
            label={building.name}
            place={building.id}
            status={ticketStatus(building.tickets)}
            selected={state.picked === building.id}
            onPress={(viaKeyboard) => onPick(building.id, viaKeyboard)}
          />,
          host,
          building.id,
        );
      })}
      <p className={styles.attribution}>
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">
          © OpenMapTiles
        </a>{" "}
        Data from{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>
      </p>
    </div>
  );
}
