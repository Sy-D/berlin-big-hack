import type { UnitNode } from "@spare-key/building";
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  Group,
  HemisphereLight,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { highlighted, layout } from "./building-layout";
import { demoTicket } from "./demo-building";
import { STOREY_GAP, sceneAnchor, sceneState, type Point, type SceneState } from "./timeline";

// The three.js scene from the landing-immersive prototype (plain three.js and GLTFLoader: no workers, no blob URLs,
// no style attributes; labels move through CSSOM). It draws only when asked to.
const SIGNAL = new Color("#ff7a1a");
const COPPER = new Color("#b8663d");
/** The share of the viewport the model may fill. The rest belongs to the text. */
const MODEL_AREA = { width: 0.5, height: 0.76 } as const;
/** Bathroom close-up, as framed by `Cam_Fault_Bathroom` in the GLB. */
const FAULT_SHOT = { offset: new Vector3(6.05, 1.15, -4.95), frameWidth: 4.6, frameHeight: 3.6 };
/** `Asset_Stopcock` in the GLB, relative to the unit origin. */
const STOPCOCK = new Vector3(5.78, 0.5, -5.91);
/** From the model towards the camera: the south-west isometric direction of the building presets. */
const VIEW = new Vector3(-1, 1, 1).normalize();
/** Lower and further west than the camera, so light reaches under each storey and shadows stay short. */
const SUN = new Vector3(-1.3, 1.15, 0.6).normalize();
const CAMERA_DISTANCE = 90;
const FLOOR_NAMES = [
  "Floor_Living",
  "Floor_Kitchen",
  "Floor_Hall",
  "Floor_Bathroom",
  "Floor_Bedroom",
];

export interface SceneLabels {
  readonly unit4: HTMLElement;
  readonly unit7: HTMLElement;
  readonly fault: HTMLElement;
}

/** What the page adds to the timeline: the hero report lights unit 4, the guest's "Yes" returns daylight. */
export interface SceneExtras {
  readonly reported: number;
  readonly daylight: number;
}

/** The hero's slot for the building, as fractions of the viewport: its centre from the middle, and its size. */
export interface HeroFrame {
  readonly centre: Point;
  readonly width: number;
  readonly height: number;
}

export interface BuildingScene {
  render(position: number, extras: SceneExtras): void;
  setHeroFrame(frame: HeroFrame): void;
  resize(): void;
  dispose(): void;
}

type Shot = { readonly target: Vector3; readonly height: number };
type Frame = { readonly frameWidth: number; readonly frameHeight: number };

function fitHeight({ frameWidth, frameHeight }: Frame, aspect: number) {
  return Math.max(frameHeight / MODEL_AREA.height, frameWidth / (aspect * MODEL_AREA.width));
}

function required<Value>(value: Value | undefined, name: string): Value {
  if (value === undefined) throw new Error(`The demo building has no ${name}`);
  return value;
}

/** Gives the named parts their own emissive materials. Instances otherwise share the template's. */
function glowingMaterials(root: Object3D, names: readonly string[]) {
  const materials: MeshStandardMaterial[] = [];
  for (const name of names) {
    root.getObjectByName(name)?.traverse((node) => {
      if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) return;
      const material = node.material.clone();
      material.emissive = SIGNAL;
      material.emissiveIntensity = 0;
      node.material = material;
      materials.push(material);
    });
  }
  return materials;
}

function overlayMaterial(depthTest: boolean) {
  return new MeshBasicMaterial({
    color: SIGNAL,
    transparent: true,
    opacity: 0,
    depthTest,
    depthWrite: false,
  });
}

/** Unit glow for a position: the story's own, the hero report before the story takes over, both gone in daylight. */
function unitGlow(unitId: string, state: SceneState, position: number, extras: SceneExtras) {
  if (unitId === "4") {
    const hero = extras.reported * (1 - Math.min(1, Math.max(0, (position - 0.6) / 0.4)));
    return Math.max(state.unit4, hero) * (1 - extras.daylight);
  }
  return state.unit7 * (1 - extras.daylight);
}

export async function createBuildingScene(
  canvas: HTMLCanvasElement,
  labels: SceneLabels,
): Promise<BuildingScene> {
  const lit = new Set<string>(highlighted);
  const focus = required(
    layout.units.find((unit) => unit.unitId === demoTicket.focusUnitId),
    "focus unit",
  );
  const unit7 = required(
    layout.units.find((unit) => unit.unitId === "7"),
    "unit 7",
  );
  const riser = required(
    layout.sharedAssets.find((asset) => asset.kind === "riser"),
    "riser",
  );
  const bottomSegment = required(riser.segments[0], "riser segment");
  const topSegment = required(riser.segments.at(-1), "riser segment");

  const { scene: template } = await new GLTFLoader().loadAsync("/models/apartment.glb");
  for (const camera of template.children.filter((node) => node.name.startsWith("Cam_"))) {
    camera.removeFromParent();
  }
  template.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
  });

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const centre = new Vector3(...layout.overviewCamera.target);
  scene.add(new HemisphereLight("#ffffff", "#d6cabb", 2.2));
  const sun = new DirectionalLight("#fff1dd", 2.5);
  sun.position.copy(centre).addScaledVector(SUN, 70);
  sun.target.position.copy(centre);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  Object.assign(sun.shadow.camera, { left: -22, right: 22, top: 18, bottom: -18, far: 150 });
  // Shadows only change when units move, not when the camera does.
  sun.shadow.autoUpdate = false;
  scene.add(sun, sun.target);

  /** Where a unit sits once the storeys have parted and the close-up has cleared its surroundings. */
  function unitOffset(unit: UnitNode, state: SceneState) {
    const storey = unit.floor * state.gap;
    if (unit.floor !== focus.floor) {
      return new Vector3(0, storey + Math.sign(unit.floor - focus.floor) * state.clear, 0);
    }
    return new Vector3(unit === focus ? 0 : state.clear * 1.4, storey, 0);
  }

  const homes: { unit: UnitNode; group: Group }[] = [];
  const unitGlows: { unitId: string; apply(amount: number): void }[] = [];
  let faultMaterials: MeshStandardMaterial[] = [];
  const unitBox = new BoxGeometry(1, 1, 1);
  const unitEdges = new EdgesGeometry(unitBox);
  for (const unit of layout.units) {
    const group = new Group();
    const apartment = template.clone();
    apartment.position.set(...unit.transform.position);
    apartment.rotation.y = unit.transform.rotationY;
    const ownRiser = apartment.getObjectByName("Asset_Riser");
    if (ownRiser) ownRiser.visible = riser.unitIds.includes(unit.unitId);
    group.add(apartment);
    scene.add(group);
    homes.push({ unit, group });
    if (unit === focus) {
      faultMaterials = glowingMaterials(apartment, ["Asset_Riser", "Asset_Stopcock"]);
    }
    if (!lit.has(unit.nodeId)) continue;

    const { min, max } = unit.bounds;
    const size = new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const volume = new Mesh(unitBox, overlayMaterial(true));
    const outline = new LineSegments(
      unitEdges,
      new LineBasicMaterial({ color: SIGNAL, transparent: true, opacity: 0, depthTest: false }),
    );
    for (const part of [volume, outline]) {
      part.position.set(...min).addScaledVector(size, 0.5);
      part.scale.copy(size);
      part.renderOrder = 2;
      group.add(part);
    }
    const floors = glowingMaterials(apartment, FLOOR_NAMES);
    unitGlows.push({
      unitId: unit.unitId,
      apply(amount) {
        volume.material.opacity = 0.14 * amount;
        outline.material.opacity = amount;
        volume.visible = outline.visible = amount > 0.001;
        for (const floor of floors) floor.emissiveIntensity = 0.3 * amount;
      },
    });
  }

  // The riser as one line through the building. A copper pipe joins the storeys once they part.
  // The lit core and halo ignore depth, so the fault reads through floors and walls.
  const pipe = new CylinderGeometry(1, 1, 1, 20);
  const [riserX, riserBottom, riserZ] = bottomSegment.start;
  const riserPipe = new Mesh(
    pipe,
    new MeshStandardMaterial({ color: COPPER, metalness: 0.2, roughness: 0.45, transparent: true }),
  );
  const riserCore = new Mesh(pipe, overlayMaterial(false));
  const riserHalo = new Mesh(pipe, overlayMaterial(false));
  // Close up, a soft sleeve around the real pipe takes over from the see-through line.
  const faultHalo = new Mesh(pipe, overlayMaterial(true));
  for (const mesh of [riserPipe, riserCore, riserHalo, faultHalo]) {
    mesh.renderOrder = 3;
    scene.add(mesh);
  }
  function span(mesh: Mesh, radius: number, from: number, to: number) {
    mesh.position.set(riserX, (from + to) / 2, riserZ);
    mesh.scale.set(radius, Math.max(0.001, to - from), radius);
  }

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 300);
  let shots: Shot[] = [];
  let heroFrame: HeroFrame = { centre: { x: 0, y: 0.1 }, width: 0.6, height: 0.4 };
  let viewport = { width: 1, height: 1 };

  function resize() {
    viewport = { width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 };
    renderer.setSize(viewport.width, viewport.height, false);
    const aspect = viewport.width / viewport.height;
    const overview = fitHeight(layout.overviewCamera, aspect);
    const gaps = (layout.slabs.length - 1) * STOREY_GAP;
    const apart = centre.clone().add(new Vector3(0, gaps / 2, 0));
    const apartHeight = fitHeight(
      {
        frameWidth: layout.overviewCamera.frameWidth,
        frameHeight: layout.overviewCamera.frameHeight + gaps * Math.sqrt(2 / 3),
      },
      aspect,
    );
    const lifted = new Vector3(0, focus.floor * STOREY_GAP, 0);
    shots = [
      // In the hero: the whole building, fitted into the slot between the copy and the field.
      {
        target: centre,
        height: Math.max(
          layout.overviewCamera.frameHeight / (heroFrame.height * 0.92),
          layout.overviewCamera.frameWidth / (aspect * heroFrame.width * 0.92),
        ),
      },
      // Two reports: the storeys part and the riser lights.
      { target: apart, height: apartHeight },
      // The bathroom of unit 4: riser and stopcock.
      {
        target: new Vector3(...focus.transform.position).add(FAULT_SHOT.offset).add(lifted),
        height: fitHeight(FAULT_SHOT, aspect),
      },
      // Back to the building for the guests' answer.
      { target: centre, height: overview },
    ];
  }

  function place(label: HTMLElement, world: Vector3, opacity: number) {
    const { x, y } = world.project(camera);
    label.style.opacity = String(opacity);
    label.style.transform = `translate3d(${((x + 1) / 2) * viewport.width}px,${((1 - y) / 2) * viewport.height}px,0)`;
  }

  /** The top north-west corner of a unit, which is its leftmost point on screen. */
  function unitCorner(unit: UnitNode, state: SceneState) {
    const { min, max } = unit.bounds;
    return new Vector3(min[0], max[1], min[2]).add(unitOffset(unit, state));
  }

  let shadowsFor = "";
  function render(position: number, extras: SceneExtras) {
    const state = sceneState(position);
    for (const { unit, group } of homes) group.position.copy(unitOffset(unit, state));
    const arrangement = `${state.gap}:${state.clear}`;
    sun.shadow.needsUpdate = arrangement !== shadowsFor;
    shadowsFor = arrangement;
    for (const { unitId, apply } of unitGlows) apply(unitGlow(unitId, state, position, extras));
    for (const material of faultMaterials) material.emissiveIntensity = 1.4 * state.fault;

    const focusBase = focus.transform.position[1] + focus.floor * state.gap;
    const bottom = riserBottom - (focus.floor > 0 ? state.clear : 0);
    const top =
      topSegment.end[1] +
      topSegment.floor * state.gap +
      (topSegment.floor > focus.floor ? state.clear : 0);
    riserPipe.material.opacity = Math.min(1, state.gap);
    riserPipe.visible = state.gap > 0.01;
    span(riserPipe, 0.05, bottom, top);
    const middle = focusBase + 1.25;
    const from = middle + (bottom - middle) * state.riser;
    const to = middle + (top - middle) * state.riser;
    const xray = state.xray * (1 - extras.daylight);
    riserCore.material.opacity = xray;
    riserHalo.material.opacity = 0.22 * xray;
    riserCore.visible = riserHalo.visible = xray > 0.001;
    span(riserCore, 0.07, from, to);
    span(riserHalo, 0.24, from, to);
    faultHalo.material.opacity = 0.3 * state.fault;
    faultHalo.visible = state.fault > 0.001;
    span(faultHalo, 0.13, focusBase - 0.25, focusBase + 2.5);

    const index = Math.min(shots.length - 2, Math.max(0, Math.floor(position)));
    const start = shots[index];
    const end = shots[index + 1];
    if (!start || !end) return;
    const travel = Math.min(1, Math.max(0, position - index));
    const target = start.target.clone().lerp(end.target, travel);
    const height = start.height * (end.height / start.height) ** travel;
    const width = (height * viewport.width) / viewport.height;
    const anchor = sceneAnchor(position, heroFrame.centre);
    camera.left = -width / 2 - anchor.x * width;
    camera.right = width / 2 - anchor.x * width;
    camera.top = height / 2 + anchor.y * height;
    camera.bottom = -height / 2 + anchor.y * height;
    camera.position.copy(target).addScaledVector(VIEW, CAMERA_DISTANCE);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    renderer.render(scene, camera);

    const storyLabels = Math.min(1, Math.max(0, (position - 0.5) / 0.3));
    place(
      labels.unit4,
      unitCorner(focus, state),
      Math.max(unitGlow("4", state, position, extras), extras.reported) *
        storyLabels *
        (1 - state.fault),
    );
    place(
      labels.unit7,
      unitCorner(unit7, state),
      unitGlow("7", state, position, extras) * (1 - state.fault),
    );
    place(
      labels.fault,
      new Vector3(...focus.transform.position).add(STOPCOCK).add(unitOffset(focus, state)),
      state.faultLabel,
    );
  }

  resize();
  return {
    render,
    resize,
    setHeroFrame(frame) {
      heroFrame = frame;
      resize();
    },
    dispose() {
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
