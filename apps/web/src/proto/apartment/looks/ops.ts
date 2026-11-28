import {
  AmbientLight,
  Color,
  DataTexture,
  DirectionalLight,
  EdgesGeometry,
  LineBasicMaterial,
  LinearToneMapping,
  LineSegments,
  Mesh,
  MeshStandardMaterial,
  MeshToonMaterial,
  NearestFilter,
  RedFormat,
} from "three";
import type { Object3D } from "three";
import { helperLayer, scaleLights } from "./look";
import type { Look } from "./look";

const ink = 0x172a24;
const registryAsset = 0x2f7d62;

function isRegistryAsset(object: Object3D) {
  for (let node: Object3D | null = object; node; node = node.parent) {
    if (node.name.startsWith("Asset_")) return true;
  }
  return false;
}

/** Keeps a hint of the material's hue and pushes it toward light paper. */
function paper(source: Color) {
  const hsl = { h: 0, s: 0, l: 0 };
  source.getHSL(hsl);
  return new Color().setHSL(hsl.h, hsl.s * 0.3, 0.5 + hsl.l * 0.42);
}

/**
 * Diagram, not render: three flat tones per surface, ink edges on every crease, the room muted
 * to paper and the registry assets in one colour. Nothing depends on soft gradients, so it holds
 * at 320 px.
 */
export const ops: Look = {
  toneMapping: LinearToneMapping,
  shadows: false,
  tint: { asset: 1, floor: 0.6, emissive: 0 },
  halo: [
    { px: 0, opacity: 0.5 },
    { px: 3, opacity: 1 },
  ],
  dress(apartment, rig) {
    const ramp = new DataTexture(new Uint8Array([150, 215, 255]), 3, 1, RedFormat);
    ramp.minFilter = NearestFilter;
    ramp.magFilter = NearestFilter;
    ramp.needsUpdate = true;
    const line = new LineBasicMaterial({ color: ink, transparent: true, opacity: 0.72 });

    const meshes: Mesh[] = [];
    apartment.traverse((child) => {
      if (child instanceof Mesh) meshes.push(child);
    });
    for (const mesh of meshes) {
      const source = mesh.material;
      if (!(source instanceof MeshStandardMaterial)) continue;
      mesh.material = new MeshToonMaterial({
        color: isRegistryAsset(mesh) ? registryAsset : paper(source.color),
        gradientMap: ramp,
        // Pushes faces back so the edge lines on top of them do not z-fight.
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
      });
      source.dispose();
      const edges = new LineSegments(new EdgesGeometry(mesh.geometry, 30), line);
      edges.layers.set(helperLayer);
      mesh.add(edges);
    }

    const sun = new DirectionalLight(0xffffff, 2.3);
    sun.position.set(-5, 10, 6);
    const ambient = new AmbientLight(0xffffff, 1.25);
    rig.add(sun, ambient);
    return { setLight: scaleLights([sun, ambient]) };
  },
};
