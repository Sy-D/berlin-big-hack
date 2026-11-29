import type { BuildingInput } from "@spare-key/building";

/** The demo building from issue #6: three floors of three units, one hot-water riser through units 1, 4 and 7. */
export const demoBuilding = {
  building: { id: "berlin-demo", floors: 3, unitsPerFloor: 3 },
  units: Array.from({ length: 9 }, (_, index) => ({
    id: String(index + 1),
    floor: Math.floor(index / 3),
    position: index % 3,
    templateId: "apartment",
    sharedAssetIds: index % 3 === 0 ? ["riser-1"] : [],
  })),
  sharedAssets: [{ id: "riser-1", kind: "riser", units: ["1", "4", "7"] }],
} satisfies BuildingInput;

/** How far each part of the story has progressed, each from 0 to 1. */
export type Lighting = {
  /** The first report, from unit 4. */
  first: number;
  /** The second report, from unit 7. */
  second: number;
  /** The shared riser, lit from the ground floor upwards. */
  riser: number;
};

export type ViewName = "apartment" | "building" | "fault";

/** Numbers in a JSON text. Float results differ in the last digits between platforms. */
export const jsonNumbers = /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g;
