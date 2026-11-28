import { ACESFilmicToneMapping, DirectionalLight, HemisphereLight } from "three";
import { planCentre, scaleLights, softHalo } from "./look";
import type { Look } from "./look";
import { castAndReceive, keyLight, shadowCatcher } from "./shadows";

/**
 * Real-time lighting: a warm key from the south-west (the Blender sun), a cool fill from the
 * camera side and one soft shadow map. Everything stays adjustable at runtime.
 */
export const studio: Look = {
  toneMapping: ACESFilmicToneMapping,
  shadows: true,
  tint: { asset: 0.5, floor: 0.4, emissive: 0.9 },
  halo: softHalo,
  dress(apartment, rig) {
    castAndReceive(apartment);
    const key = keyLight(rig, { color: 0xffdcb8, intensity: 4.3, from: [-7, 11, 4], softness: 5 });
    const fill = new DirectionalLight(0xbcd2ff, 0.7);
    fill.position.set(planCentre.x + 6, 6, planCentre.z + 9);
    fill.target.position.set(planCentre.x, 0, planCentre.z);
    const bounce = new HemisphereLight(0xfff1e0, 0x8088a0, 0.75);
    rig.add(fill, fill.target, bounce);
    const ground = shadowCatcher(rig, 0x1b2a33, 0.2);
    return { setLight: scaleLights([key, fill, bounce]), ground };
  },
};
