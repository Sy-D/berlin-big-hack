import { DirectionalLight, HemisphereLight, NeutralToneMapping } from "three";
import { planCentre, scaleLights, softHalo } from "./look";
import type { Look } from "./look";
import { castAndReceive, keyLight, shadowCatcher } from "./shadows";

/**
 * Dollhouse: the look of the reference room. Low warm sun, lavender sky bounce and a violet
 * ground shadow on a lavender backdrop.
 *
 * Until variants/apartment_baked.glb lands this is a real-time stand-in for the bake, so the
 * mood can be judged now. The lightmap replaces these lights, not the direction.
 */
export const baked: Look = {
  toneMapping: NeutralToneMapping,
  shadows: true,
  tint: { asset: 0.5, floor: 0.4, emissive: 1 },
  halo: softHalo,
  dress(apartment, rig) {
    castAndReceive(apartment);
    const sun = keyLight(rig, { color: 0xffe2c2, intensity: 3.5, from: [-9, 8, 5], softness: 8 });
    const sky = new HemisphereLight(0xd2cdf4, 0x5f5594, 1.05);
    const rim = new DirectionalLight(0xffb3d2, 0.25);
    rim.position.set(planCentre.x + 7, 5, planCentre.z - 8);
    rim.target.position.set(planCentre.x, 0, planCentre.z);
    rig.add(sky, rim, rim.target);
    const ground = shadowCatcher(rig, 0x2e2462, 0.34);
    return { setLight: scaleLights([sun, sky, rim]), ground };
  },
};
