import { DirectionalLight, HemisphereLight, LinearToneMapping } from "three";
import { scaleLights, softHalo } from "./look";
import type { Look } from "./look";

/** Baseline: what the GLB looks like with the least lighting that still shows form. */
export const flat: Look = {
  toneMapping: LinearToneMapping,
  shadows: false,
  tint: { asset: 0.55, floor: 0.4, emissive: 0.5 },
  halo: softHalo,
  dress(_apartment, rig) {
    const sky = new HemisphereLight(0xffffff, 0x9aa0a6, 1.7);
    const sun = new DirectionalLight(0xffffff, 2.1);
    sun.position.set(-6, 10, 8);
    rig.add(sky, sun);
    return { setLight: scaleLights([sky, sun]) };
  },
};
