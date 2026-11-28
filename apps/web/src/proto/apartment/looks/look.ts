import type { Group, Light, Object3D, ToneMapping } from "three";

/** One ring of the highlight halo. `px` is its reach past the silhouette in CSS pixels. */
export type HaloStep = { px: number; opacity: number };

export type LookRig = {
  /**
   * Scales the look's lighting. 1 is the look's default. `units` are the drawn apartments, for a
   * look whose light is in their materials and not in the rig.
   */
  setLight(scale: number, units: readonly Group[]): void;
  /** A shadow catcher under the slab. The stage lowers it when a second storey is shown. */
  ground?: Object3D;
};

export type Look = {
  toneMapping: ToneMapping;
  shadows: boolean;
  /** How far a highlighted surface moves toward the signal colour, per unit of highlight strength. */
  tint: { asset: number; floor: number; emissive: number };
  halo: readonly HaloStep[];
  /** Replaces materials on the freshly parsed apartment and adds lights to the rig. */
  dress(apartment: Group, rig: Group): LookRig;
};

/** Helper objects (edges, halos, ground) live on this layer so the picking ray skips them. */
export const helperLayer = 1;

/** The halo drawn through walls: a faint fill over hidden parts, then rings that fade out. */
export const softHalo: readonly HaloStep[] = [
  { px: 0, opacity: 0.28 },
  { px: 2, opacity: 0.6 },
  { px: 5, opacity: 0.34 },
  { px: 9, opacity: 0.18 },
  { px: 14, opacity: 0.08 },
];

export function scaleLights(lights: readonly Light[]): (scale: number) => void {
  const defaults = lights.map((light) => light.intensity);
  return (scale) => {
    for (const [index, light] of lights.entries()) light.intensity = (defaults[index] ?? 0) * scale;
  };
}

/** Floor plan centre in glTF coordinates (x east, y up, z south), from assets3d/README.md. */
export const planCentre = { x: 3.75, y: 0, z: -3 } as const;
