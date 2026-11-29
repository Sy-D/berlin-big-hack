import { layout, partName, type PartKind, RISER_UNIT_IDS } from "./landing";
import { type BuildingId, buildingOf, buildingsIn, type CityId, cityOf } from "./places";

/** The zoom levels, outermost first. */
export const LEVELS = ["globe", "city", "building", "apartment", "object"] as const;
export type Level = (typeof LEVELS)[number];

export type Fitting = Exclude<PartKind, "unit">;
export const FITTINGS = [
  "riser",
  "stopcock",
  "keyBox",
  "frontDoor",
] as const satisfies readonly Fitting[];

/** Where the camera is, and what it last looked at on each level, so zooming back in returns there. */
export interface ExploreState {
  readonly level: Level;
  readonly cityId: CityId;
  readonly buildingId: BuildingId;
  readonly unitId: string;
  readonly fitting: Fitting;
  /** A building picked on the city map: its dot is ringed and the tray shows its details. Any other move clears it. */
  readonly picked?: BuildingId;
}

export type ExploreEvent =
  | { readonly type: "zoomIn" }
  | { readonly type: "zoomOut" }
  | { readonly type: "goTo"; readonly level: Level }
  | { readonly type: "selectCity"; readonly cityId: CityId }
  | { readonly type: "selectBuilding"; readonly buildingId: BuildingId }
  | { readonly type: "selectUnit"; readonly unitId: string }
  | { readonly type: "selectFitting"; readonly fitting: Fitting }
  | { readonly type: "pick"; readonly buildingId: BuildingId }
  | { readonly type: "unpick" };

export const initialState: ExploreState = {
  level: "building",
  cityId: "berlin",
  buildingId: "linienstrasse",
  unitId: "4",
  fitting: "riser",
};

/** The fittings a unit has. Only the units on the shared hot-water riser have a riser. */
export function fittingsOf(unitId: string): readonly Fitting[] {
  return FITTINGS.filter((fitting) => fitting !== "riser" || RISER_UNIT_IDS.includes(unitId));
}

export function depth(level: Level) {
  return LEVELS.indexOf(level);
}

/** A fitting the unit has: the current one if it can stay, else the unit's first. */
function fittingIn(unitId: string, wanted: Fitting): Fitting {
  const available = fittingsOf(unitId);
  return available.includes(wanted) ? wanted : (available[0] ?? "stopcock");
}

export function explore(state: ExploreState, event: ExploreEvent): ExploreState {
  const { picked, ...rest } = state;
  // Keep the same object when nothing was picked, so an event that changes nothing returns the state as it was.
  const unpicked = picked ? rest : state;
  switch (event.type) {
    case "pick":
      if (state.level !== "city" || buildingOf(event.buildingId).cityId !== state.cityId)
        return state;
      return { ...state, picked: event.buildingId };
    case "unpick":
      return unpicked;
    case "zoomIn":
      // Zooming in from the city map enters the picked building, not the one entered last.
      if (picked && state.level === "city")
        return move(unpicked, { type: "selectBuilding", buildingId: picked });
      return move(unpicked, event);
    default:
      return move(unpicked, event);
  }
}

function move(
  state: ExploreState,
  event: Exclude<ExploreEvent, { type: "pick" | "unpick" }>,
): ExploreState {
  switch (event.type) {
    case "zoomIn":
    case "zoomOut": {
      const step = event.type === "zoomIn" ? 1 : -1;
      const level = LEVELS[Math.min(LEVELS.length - 1, Math.max(0, depth(state.level) + step))];
      return level ? { ...state, level } : state;
    }
    case "goTo":
      return { ...state, level: event.level };
    case "selectCity": {
      const keep = buildingOf(state.buildingId).cityId === event.cityId;
      const first = buildingsIn(event.cityId)[0];
      return {
        ...state,
        level: "city",
        cityId: event.cityId,
        buildingId: keep || !first ? state.buildingId : first.id,
      };
    }
    case "selectBuilding":
      return {
        ...state,
        level: "building",
        buildingId: event.buildingId,
        cityId: buildingOf(event.buildingId).cityId,
      };
    case "selectUnit":
      if (!layout.units.some((unit) => unit.unitId === event.unitId)) return state;
      return {
        ...state,
        level: "apartment",
        unitId: event.unitId,
        fitting: fittingIn(event.unitId, state.fitting),
      };
    case "selectFitting":
      if (!fittingsOf(state.unitId).includes(event.fitting)) return state;
      return { ...state, level: "object", fitting: event.fitting };
  }
}

/** What each level shows, for the breadcrumb and the live region. */
export function levelName(state: ExploreState, level: Level) {
  switch (level) {
    case "globe":
      return "All cities";
    case "city":
      return cityOf(state.cityId).name;
    case "building":
      return buildingOf(state.buildingId).name;
    case "apartment":
      return `Unit ${state.unitId}`;
    case "object":
      return partName({ kind: state.fitting, unitId: state.unitId })[0];
  }
}

export function floorName(unitId: string) {
  const floor = layout.units.find((unit) => unit.unitId === unitId)?.floor ?? 0;
  return floor === 0 ? "Ground floor" : `Floor ${floor}`;
}

/** The breadcrumb: every level from the globe down to the current one. */
export function trail(state: ExploreState) {
  return LEVELS.slice(0, depth(state.level) + 1).map((level) => ({
    level,
    name: levelName(state, level),
  }));
}
