// Prototype data for /proto/apartment. No three.js import here: the route chrome reads this file,
// and the 3D chunk stays behind the dynamic import in Harness.tsx.

import type { LookId } from "./search";

export { lookIds } from "./search";
export type { LookId };

export type Tuning = { light: number; exposure: number; highlight: number };

type LookInfo = {
  name: string;
  axis: string;
  /** The GLB this look draws. Its images, if it has any, are separate files beside it. */
  model: string;
  defaults: Tuning;
};

export const looks = {
  flat: {
    name: "Flat",
    axis: "Baseline: the current GLB under one hemisphere and one sun, no shadows, no tone mapping.",
    model: "/models/variants/apartment_flat.glb",
    defaults: { light: 1, exposure: 1, highlight: 1 },
  },
  studio: {
    name: "Soft studio",
    axis: "Real-time lighting: warm key, cool fill, a soft shadow map and ACES tone mapping, over ambient occlusion baked into the vertices.",
    model: "/models/variants/apartment_ao.glb",
    defaults: { light: 1, exposure: 1, highlight: 1 },
  },
  baked: {
    name: "Baked dollhouse",
    axis: "Offline lighting: a baked lightmap carries the mood, the browser only displays it.",
    model: "/models/variants/apartment_baked.glb",
    defaults: { light: 1, exposure: 1, highlight: 1 },
  },
  textured: {
    name: "Textured dollhouse",
    axis: "Offline lighting plus material detail: the same lightmap over tiling wood, tile and fabric textures.",
    model: "/models/variants/apartment_textured.glb",
    defaults: { light: 1, exposure: 1, highlight: 1 },
  },
  ops: {
    name: "Clean ops",
    axis: "Diagram: muted room, ink edges, registry assets in one colour, a hard outline highlight.",
    model: "/models/apartment.glb",
    defaults: { light: 1, exposure: 1, highlight: 1 },
  },
} satisfies Record<LookId, LookInfo>;

export const assetIds = [
  "Asset_Boiler",
  "Asset_WaterHeater",
  "Asset_Radiator",
  "Asset_Router",
  "Asset_Stopcock",
  "Asset_KeyBox",
  "Asset_Riser",
] as const;
export type AssetId = (typeof assetIds)[number];

export const assets = {
  Asset_Boiler: { name: "Gas boiler", room: "Kitchen" },
  Asset_WaterHeater: { name: "Hot-water tank", room: "Bathroom" },
  Asset_Radiator: { name: "Radiator", room: "Living room" },
  Asset_Router: { name: "Router", room: "Living room" },
  Asset_Stopcock: { name: "Stopcock", room: "Bathroom" },
  Asset_KeyBox: { name: "Key box", room: "Entrance hall" },
  Asset_Riser: { name: "Heating riser", room: "Bathroom" },
} satisfies Record<AssetId, { name: string; room: string }>;

export const floorNames = [
  "Floor_Living",
  "Floor_Kitchen",
  "Floor_Hall",
  "Floor_Bathroom",
  "Floor_Bedroom",
] as const;

export const viewIds = ["unit", "fault", "technician", "building"] as const;
export type ViewId = (typeof viewIds)[number];

/** `camera` is the node name in the GLB. The building view is derived from Cam_Unit. */
export const views = {
  unit: { name: "Unit", camera: "Cam_Unit" },
  fault: { name: "Fault bathroom", camera: "Cam_Fault_Bathroom" },
  technician: { name: "Technician entrance", camera: "Cam_Technician_Entrance" },
  building: { name: "Building", camera: "Cam_Unit" },
} satisfies Record<ViewId, { name: string; camera: string }>;

/** One storey, from assets3d/README.md: 0.25 m slab plus 2.5 m room. */
export const storeyHeight = 2.75;
