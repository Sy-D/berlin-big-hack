import { DirectionalLight, Mesh, PlaneGeometry, ShadowMaterial } from "three";
import type { ColorRepresentation, Group } from "three";
import { helperLayer, planCentre } from "./look";

type KeyLight = {
  color: ColorRepresentation;
  intensity: number;
  /** Offset from the floor plan centre, in metres. */
  from: readonly [x: number, y: number, z: number];
  /** Shadow blur radius in shadow-map texels. */
  softness: number;
};

/** A shadow-casting sun aimed at the floor plan, with a frustum that also covers a storey below. */
export function keyLight(rig: Group, { color, intensity, from, softness }: KeyLight) {
  const key = new DirectionalLight(color, intensity);
  key.position.set(planCentre.x + from[0], planCentre.y + from[1], planCentre.z + from[2]);
  key.target.position.set(planCentre.x, planCentre.y, planCentre.z);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -9;
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 40;
  key.shadow.bias = -0.0008;
  key.shadow.normalBias = 0.06;
  key.shadow.radius = softness;
  rig.add(key, key.target);
  return key;
}

export function castAndReceive(apartment: Group) {
  apartment.traverse((child) => {
    if (!(child instanceof Mesh)) return;
    child.castShadow = true;
    child.receiveShadow = true;
  });
}

/** An invisible plane just under the slab that only shows the shadow falling on it. */
export function shadowCatcher(rig: Group, color: ColorRepresentation, opacity: number) {
  const ground = new Mesh(new PlaneGeometry(60, 60), new ShadowMaterial({ color, opacity }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(planCentre.x, -0.26, planCentre.z);
  ground.receiveShadow = true;
  ground.layers.set(helperLayer);
  rig.add(ground);
  return ground;
}
