import {
  Box3,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { APARTMENT_MODEL_URL, RISER_UNIT_IDS } from "./landing";
import { type Fitting, FITTINGS } from "./levels";

// The closest level: one apartment from the same model file as the building, with the camera on one fitting. The
// building scene has no close-up camera, so this view is its own small scene. It eases in from the whole apartment,
// or cuts under reduced motion.

const NODE_OF = {
  riser: "Asset_Riser",
  stopcock: "Asset_Stopcock",
  keyBox: "Asset_KeyBox",
  frontDoor: "Shell_FrontDoor",
} as const satisfies Record<Fitting, string>;
/** From the fitting towards the camera: high and from the front-left, over the cut-away walls. */
const VIEW = new Vector3(-0.55, 1.1, 0.9).normalize();
const FOV = 35;

export interface CloseupScene {
  show(unitId: string, fitting: Fitting, reducedMotion: boolean): void;
  resize(): void;
  dispose(): void;
}

interface Shot {
  readonly target: Vector3;
  readonly distance: number;
}

function shotOf(node: Object3D, padding: number): Shot {
  const bounds = new Box3().setFromObject(node);
  const size = bounds.getSize(new Vector3());
  const radius = Math.max(0.5, size.length() / 2);
  return {
    target: bounds.getCenter(new Vector3()),
    distance: (radius / Math.sin(((FOV / 2) * Math.PI) / 180)) * padding,
  };
}

export async function createCloseupScene(canvas: HTMLCanvasElement): Promise<CloseupScene> {
  const { scene: apartment } = await new GLTFLoader().loadAsync(APARTMENT_MODEL_URL);
  for (const camera of apartment.children.filter((node) => node.name.startsWith("Cam_"))) {
    camera.removeFromParent();
  }
  const glowing = new Map<Fitting, MeshStandardMaterial[]>();
  for (const fitting of FITTINGS) {
    const materials: MeshStandardMaterial[] = [];
    apartment.getObjectByName(NODE_OF[fitting])?.traverse((node) => {
      if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) return;
      node.material = node.material.clone();
      materials.push(node.material);
    });
    glowing.set(fitting, materials);
  }
  apartment.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
  });

  // The brand's deep lime from the Arbio tokens, so the lit fitting matches the page around it.
  const highlight = new Color(
    getComputedStyle(canvas).getPropertyValue("--color-lime-deep").trim(),
  );
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  const scene = new Scene();
  scene.add(apartment, new HemisphereLight("#ffffff", "#d6cabb", 2.2));
  const sun = new DirectionalLight("#fff1dd", 2.4);
  const middle = new Box3().setFromObject(apartment).getCenter(new Vector3());
  sun.position.copy(middle).add(new Vector3(-12, 14, 8));
  sun.target.position.copy(middle);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, far: 60 });
  scene.add(sun, sun.target);

  const camera = new PerspectiveCamera(FOV, 1, 0.05, 200);
  const whole = shotOf(apartment, 1.05);
  let shown: Shot = whole;
  let goal: Shot = whole;
  let reduced = false;
  let frameRequest = 0;
  let lastFrame = 0;

  function place(shot: Shot) {
    camera.position.copy(shot.target).addScaledVector(VIEW, shot.distance);
    camera.lookAt(shot.target);
  }

  function draw(now: number) {
    frameRequest = 0;
    const elapsed = lastFrame ? Math.min(250, now - lastFrame) : 16;
    const travel = reduced ? 1 : 1 - Math.exp(-elapsed / 220);
    const target = shown.target.clone().lerp(goal.target, travel);
    const distance = shown.distance + (goal.distance - shown.distance) * travel;
    const arrived =
      target.distanceTo(goal.target) < 0.002 && Math.abs(distance - goal.distance) < 0.002;
    shown = arrived ? goal : { target, distance };
    place(shown);
    renderer.render(scene, camera);
    lastFrame = arrived ? 0 : now;
    if (!arrived) frameRequest = requestAnimationFrame(draw);
  }

  function requestDraw() {
    frameRequest ||= requestAnimationFrame(draw);
  }

  return {
    show(unitId, fitting, reducedMotion) {
      reduced = reducedMotion;
      const riser = apartment.getObjectByName(NODE_OF.riser);
      if (riser) riser.visible = RISER_UNIT_IDS.includes(unitId);
      for (const [kind, materials] of glowing) {
        for (const material of materials) {
          material.emissive.copy(highlight);
          material.emissiveIntensity = kind === fitting ? 0.55 : 0;
        }
      }
      const node = apartment.getObjectByName(NODE_OF[fitting]);
      // Each visit starts from the whole apartment, so the close-up reads as a zoom into the room.
      shown = whole;
      goal = node ? shotOf(node, 1.6) : whole;
      requestDraw();
    },
    resize() {
      const width = canvas.clientWidth || 1;
      const height = canvas.clientHeight || 1;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      requestDraw();
    },
    dispose() {
      cancelAnimationFrame(frameRequest);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
