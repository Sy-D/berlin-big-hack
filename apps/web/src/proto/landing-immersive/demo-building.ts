import type { BuildingInput } from "@spare-key/building";

const FLOORS = 3;
const UNITS_PER_FLOOR = 3;
const RISER = "riser-1";

/** The demo building: units 1 to 9 in floor order, with one hot-water riser through units 1, 4 and 7. */
export const demoBuilding: BuildingInput = {
  building: { id: "berlin-demo", floors: FLOORS, unitsPerFloor: UNITS_PER_FLOOR },
  units: Array.from({ length: FLOORS * UNITS_PER_FLOOR }, (_, index) => ({
    id: String(index + 1),
    floor: Math.floor(index / UNITS_PER_FLOOR),
    position: index % UNITS_PER_FLOOR,
    templateId: "apartment",
    sharedAssetIds: index % UNITS_PER_FLOOR === 0 ? [RISER] : [],
  })),
  sharedAssets: [{ id: RISER, kind: "riser", units: ["1", "4", "7"] }],
};

/** The ticket in the story: two reports, one shared riser. */
export const demoTicket = {
  focusUnitId: "4",
  unitIds: ["4", "7"],
  sharedAssetIds: [RISER],
} as const;
