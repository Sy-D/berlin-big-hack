import type { BuildingInput, TemplateId } from "@spare-key/building";

const FLOORS = 3;
const UNITS_PER_FLOOR = 3;
const RISER = "riser-1";
/** One template per position: the hero apartment on the riser, then a two-room flat and a studio. */
const COLUMN_TEMPLATES = ["apartment", "two_room", "studio"] as const satisfies TemplateId[];

/**
 * The demo building: units 1 to 9 in floor order, with one hot-water riser through units 1, 4 and 7. Each position
 * holds one kind of flat on every storey, so the stacked units still share their riser and ceilings.
 */
export const demoBuilding: BuildingInput = {
  building: { id: "berlin-demo", floors: FLOORS, unitsPerFloor: UNITS_PER_FLOOR },
  units: Array.from({ length: FLOORS * UNITS_PER_FLOOR }, (_, index) => ({
    id: String(index + 1),
    floor: Math.floor(index / UNITS_PER_FLOOR),
    position: index % UNITS_PER_FLOOR,
    templateId: COLUMN_TEMPLATES[index % UNITS_PER_FLOOR] ?? "apartment",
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
