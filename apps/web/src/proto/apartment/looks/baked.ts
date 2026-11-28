import {
  LinearToneMapping,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import { softHalo } from "./look";
import type { Look } from "./look";
import { keyLight, shadowCatcher } from "./shadows";

/** The lightmap stores lighting / 1.5, so bright spots fit in 8 bits (assets3d/bake_variants.py). */
const lightScale = 1.5;
/** three.js divides a lightmap by PI. */
const lightMapIntensity = lightScale * Math.PI;

/**
 * Dollhouse: the look of the reference room, baked in Blender. Low warm sun, lavender sky bounce
 * and two lamp glows are in one lightmap, and no scene light adds to it. The textured variant
 * uses the same look: its model also carries tiling detail textures.
 *
 * Each pixel is base colour x detail texture x lightmap x 1.5 + emissive, the formula of the
 * stills in assets3d/variants. Linear tone mapping at exposure 1 leaves that unchanged.
 */
export const baked: Look = {
  toneMapping: LinearToneMapping,
  shadows: true,
  tint: { asset: 0.5, floor: 0.4, emissive: 1 },
  halo: softHalo,
  dress(apartment, rig) {
    const converted = new Map<MeshStandardMaterial, MeshLambertMaterial>();
    apartment.traverse((child) => {
      if (!(child instanceof Mesh) || !(child.material instanceof MeshStandardMaterial)) return;
      const source = child.material;
      let material = converted.get(source);
      if (!material) {
        // glTF has no lightmap slot. The bake ships the lightmap in the occlusion slot on the
        // second UV set, and GLTFLoader reads that as aoMap with linear data.
        const lightMap = source.aoMap;
        if (!lightMap) throw new Error(`The material ${source.name} has no lightmap`);
        lightMap.colorSpace = SRGBColorSpace;
        // Lambert, not Standard: a metal with a lightmap and no environment map draws black.
        material = new MeshLambertMaterial({
          name: source.name,
          color: source.color,
          map: source.map,
          lightMap,
          lightMapIntensity,
          emissive: source.emissive,
          emissiveIntensity: source.emissiveIntensity,
          side: source.side,
        });
        converted.set(source, material);
        source.dispose();
      }
      child.material = material;
      child.castShadow = true;
    });

    // The bake has no ground plane, so the shadow on the backdrop still needs a shadow map. Its
    // sun stands where the baked sun stands and has no intensity: it darkens the catcher and adds
    // nothing to the lightmapped surfaces.
    keyLight(rig, { color: 0xffffff, intensity: 0, from: [6.9, 9, 8.2], softness: 8 });
    const ground = shadowCatcher(rig, 0x2e2462, 0.34);
    return {
      setLight(scale, units) {
        for (const unit of units) {
          unit.traverse((child) => {
            if (child instanceof Mesh && child.material instanceof MeshLambertMaterial) {
              child.material.lightMapIntensity = lightMapIntensity * scale;
            }
          });
        }
      },
      ground,
    };
  },
};
