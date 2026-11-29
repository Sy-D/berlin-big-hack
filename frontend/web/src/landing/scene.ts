import {
  Box3,
  BoxGeometry,
  Cache,
  Color,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  LoadingManager,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  Raycaster,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { BuildingScene, TemplateId } from "@sparekey/building";
import { layout as demoLayout } from "./building/building-layout";
import { type MarkStatus, type Part, type PartKind, RISER_UNIT_IDS } from "./parts";
import type { LitUnit, UnitRole } from "./reply";

// The demo building from the landing-immersive scene, drawn on demand, with parts a guest can click. Plain three.js
// and GLTFLoader: no workers, no blob URLs, no style attributes. Labels and the cursor change through CSSOM.
//
// The "Textured dollhouse" look (PR #40): each template's light is baked into a lightmap and the floors and fabrics
// carry small tiling textures, so the scene has no lights of its own. The GLBs name their PNGs by relative URI, and
// the loader fetches them from the model folder, which the CSP (`default-src 'self'`) allows; an image embedded in a
// GLB would need a blob: URL. See frontend/assets3d/README.md, section Textured dollhouse.

export type GlowStatus = MarkStatus | "in_progress" | "done";

/** The unit other pages show in close-up: on the top floor, so no floor above has to step aside. */
export const closeUpUnitId = demoLayout.units.at(-1)?.unitId ?? null;

export interface SceneMark {
  readonly part: Part;
  readonly status: GlowStatus;
}

/**
 * The glow colours, read from the brand tokens in base.css (`--color-lit`, `--color-source`, `--color-broken`,
 * `--color-attention`, `--color-done`), so the labels and legends over the model match them. Read when a scene starts:
 * the module itself loads outside the browser too (models.test.ts).
 */
function glowPalette() {
  const style = getComputedStyle(document.documentElement);
  const token = (name: string) => {
    const value = style.getPropertyValue(name).trim();
    if (!value) throw new Error(`base.css defines no ${name}`);
    return new Color(value);
  };
  /** Units and the riser on the ticket in the latest reply. */
  const lit = token("--color-lit");
  return {
    lit,
    status: {
      broken: token("--color-broken"),
      attention: token("--color-attention"),
      in_progress: lit,
      done: token("--color-done"),
    } satisfies Record<GlowStatus, Color>,
    /** How each role lights a unit: the unit with the problem, the likely source above, the ceiling to check below. */
    role: {
      affected: { color: lit, amount: 0.8 },
      source: { color: token("--color-source"), amount: 0.8 },
      check: { color: lit, amount: 0.4 },
    } satisfies Record<UnitRole, { color: Color; amount: number }>,
  };
}
/** From the model towards the camera: the south-west isometric view of the building presets. */
export const VIEW = new Vector3(-1, 1, 1).normalize();
export const MODELS = "/models/textured/";
export const MODEL_OF = {
  apartment: "apartment_textured.glb",
  two_room: "two_room_textured.glb",
  studio: "studio_textured.glb",
} as const satisfies Record<TemplateId, string>;
/** Phones and touch screens get the 1024 px lightmaps: a quarter of the bytes, and the units are small there. */
const SMALL_SCREEN = "(max-width: 768px), (pointer: coarse)";
/** The bake stores lighting / 1.5 so bright spots fit in 8 bits, and three.js divides a lightmap by PI. */
const LIGHT_MAP_INTENSITY = 1.5 * Math.PI;
export const CAMERA_DISTANCE = 90;
/** The share of the canvas the framed model may fill. */
export const FILL = 0.9;
/** Small fittings get a pick target at least this big (metres), so a finger can hit them on a phone. */
const MIN_TARGET = 0.9;
export const NODE_OF = {
  riser: "Asset_Riser",
  stopcock: "Asset_Stopcock",
  keyBox: "Asset_KeyBox",
  frontDoor: "Shell_FrontDoor",
} as const satisfies Record<Exclude<PartKind, "unit">, string>;
const FITTINGS = ["riser", "stopcock", "keyBox", "frontDoor"] as const;
export const FLOOR_NAMES = [
  "Floor_Living",
  "Floor_Kitchen",
  "Floor_Hall",
  "Floor_Bathroom",
  "Floor_Bedroom",
  "Floor_Bedroom2",
];

export interface SceneView {
  readonly marks: readonly SceneMark[];
  readonly litUnits: readonly LitUnit[];
  readonly riserLit: boolean;
  /** The unit the camera looks into, or null for the whole building. */
  readonly focusUnitId: string | null;
  readonly reducedMotion: boolean;
}

export interface SplitScene {
  update(view: SceneView): void;
  /** The part under a point in canvas pixels, or null. Fittings count only inside the unit in focus. */
  pick(x: number, y: number): Part | null;
  resize(): void;
  dispose(): void;
}

interface Glow {
  current: number;
  target: number;
  color: Color;
  apply(amount: number, color: Color): void;
}

interface Frame {
  readonly target: Vector3;
  readonly height: number;
}

function required<Value>(value: Value | undefined, name: string): Value {
  if (value === undefined) throw new Error(`The demo building has no ${name}`);
  return value;
}

/** Gives a part its own emissive materials. Clones otherwise share the template's, so one glow would light all units. */
function ownMaterials(root: Object3D) {
  const materials: MeshLambertMaterial[] = [];
  root.traverse((node) => {
    if (!(node instanceof Mesh) || !(node.material instanceof MeshLambertMaterial)) return;
    const material = node.material.clone();
    material.emissiveIntensity = 0;
    node.material = material;
    materials.push(material);
  });
  return materials;
}

/**
 * glTF has no lightmap slot, so the bake ships the lightmap in the occlusion slot on the second UV set, and GLTFLoader
 * reads it as a linear aoMap on channel 1. Lambert, not Standard: a metal with a lightmap and no environment map draws
 * black. Each pixel is base colour x detail texture x lightmap x 1.5 + emissive, as in the Blender stills.
 */
function applyLightMaps(root: Object3D, name: string) {
  const converted = new Map<MeshStandardMaterial, MeshLambertMaterial>();
  root.traverse((node) => {
    if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) return;
    const source = node.material;
    let material = converted.get(source);
    if (!material) {
      const lightMap = source.aoMap;
      if (!lightMap) throw new Error(`${name}: the material ${source.name} has no lightmap`);
      lightMap.colorSpace = SRGBColorSpace;
      material = new MeshLambertMaterial({
        name: source.name,
        color: source.color,
        map: source.map,
        lightMap,
        lightMapIntensity: LIGHT_MAP_INTENSITY,
        emissive: source.emissive,
        emissiveIntensity: source.emissiveIntensity,
        side: source.side,
      });
      converted.set(source, material);
      source.dispose();
    }
    node.material = material;
  });
}

/** Loads the models the layout places, so a building of one template (the caretaker's) fetches only that one. */
async function loadTemplates(used: ReadonlySet<TemplateId>) {
  // One fetch and one decode per detail texture, although all three models name it.
  Cache.enabled = true;
  const manager = new LoadingManager();
  if (window.matchMedia(SMALL_SCREEN).matches) {
    manager.setURLModifier((url) => url.replace(/_lightmap\.png$/, "_lightmap_1024.png"));
  }
  const loader = new GLTFLoader(manager);
  const entries = await Promise.all(
    [...used].map(async (templateId) => {
      const file = MODEL_OF[templateId];
      const { scene: template } = await loader.loadAsync(`${MODELS}${file}`);
      for (const camera of template.children.filter((node) => node.name.startsWith("Cam_"))) {
        camera.removeFromParent();
      }
      applyLightMaps(template, file);
      return [templateId, template] as const;
    }),
  );
  return new Map<TemplateId, Group>(entries);
}

function overlay(depthTest: boolean) {
  return new MeshBasicMaterial({ transparent: true, opacity: 0, depthTest, depthWrite: false });
}

/** A building to draw: its laid-out units and the units a shared riser runs through. */
export interface SceneBuilding {
  readonly layout: BuildingScene;
  readonly riserUnitIds: readonly string[];
}

const DEMO: SceneBuilding = { layout: demoLayout, riserUnitIds: RISER_UNIT_IDS };

export async function createSplitScene(
  canvas: HTMLCanvasElement,
  labels: ReadonlyMap<string, HTMLElement>,
  building: SceneBuilding = DEMO,
): Promise<SplitScene> {
  const { layout, riserUnitIds } = building;
  const palette = glowPalette();
  const templates = await loadTemplates(new Set(layout.units.map((unit) => unit.templateId)));

  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new Scene();
  const centre = new Vector3(...layout.overviewCamera.target);

  const glows = new Map<string, Glow>();
  /** Pick targets: one box per unit, one per fitting. Hidden materials, so they never draw. */
  const targets: Mesh[] = [];
  /** The fittings' own meshes. A tap on one wins over the enlarged targets, which overlap where fittings sit close. */
  const fittingMeshes: Object3D[] = [];
  const partOf = new Map<Object3D, Part>();
  /** One group per unit, so the floors above the unit in focus can step aside. */
  const groups = new Map<string, Group>();
  const hidden = new MeshBasicMaterial({ visible: false });
  const box = new BoxGeometry(1, 1, 1);
  const edges = new EdgesGeometry(box);
  const sphere = new SphereGeometry(0.5, 24, 16);

  for (const unit of layout.units) {
    const group = new Group();
    groups.set(unit.unitId, group);
    scene.add(group);
    const apartment = required(templates.get(unit.templateId), `${unit.templateId} model`).clone();
    apartment.position.set(...unit.transform.position);
    apartment.rotation.y = unit.transform.rotationY;
    const onRiser = riserUnitIds.includes(unit.unitId);
    const ownRiser = apartment.getObjectByName(NODE_OF.riser);
    if (ownRiser) ownRiser.visible = onRiser;
    group.add(apartment);
    apartment.updateMatrixWorld(true);

    const { min, max } = unit.bounds;
    const size = new Vector3(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
    const middle = new Vector3(...min).addScaledVector(size, 0.5);
    const pickBox = new Mesh(box, hidden);
    pickBox.position.copy(middle);
    pickBox.scale.copy(size);
    partOf.set(pickBox, { kind: "unit", unitId: unit.unitId });
    targets.push(pickBox);

    const volume = new Mesh(box, overlay(true));
    const outline = new LineSegments(
      edges,
      new LineBasicMaterial({ transparent: true, opacity: 0, depthTest: false }),
    );
    for (const part of [volume, outline]) {
      part.position.copy(middle);
      part.scale.copy(size);
      part.renderOrder = 2;
    }
    group.add(volume, outline, pickBox);
    const floors = FLOOR_NAMES.flatMap((name) => {
      const floor = apartment.getObjectByName(name);
      return floor ? ownMaterials(floor) : [];
    });
    glows.set(`unit:${unit.unitId}`, {
      current: 0,
      target: 0,
      color: palette.lit,
      apply(amount, color) {
        volume.material.color.copy(color);
        volume.material.opacity = 0.12 * amount;
        outline.material.color.copy(color);
        outline.material.opacity = amount;
        volume.visible = outline.visible = amount > 0.001;
        for (const floor of floors) {
          floor.emissive.copy(color);
          floor.emissiveIntensity = 0.25 * amount;
        }
      },
    });

    for (const kind of FITTINGS) {
      if (kind === "riser" && !onRiser) continue;
      const node = required(apartment.getObjectByName(NODE_OF[kind]) ?? undefined, NODE_OF[kind]);
      const bounds = new Box3().setFromObject(node);
      const centreOf = bounds.getCenter(new Vector3());
      const extent = bounds
        .getSize(new Vector3())
        .max(new Vector3(MIN_TARGET, MIN_TARGET, MIN_TARGET));
      const target = new Mesh(box, hidden);
      target.position.copy(centreOf);
      target.scale.copy(extent);
      const part = { kind, unitId: unit.unitId };
      partOf.set(target, part);
      targets.push(target);
      node.traverse((child) => {
        if (!(child instanceof Mesh)) return;
        partOf.set(child, part);
        fittingMeshes.push(child);
      });

      // A soft halo that shows through walls, so a small fitting reads from the whole-building view.
      const halo = new Mesh(sphere, overlay(false));
      halo.position.copy(centreOf);
      halo.scale.copy(extent).multiplyScalar(kind === "frontDoor" ? 1.1 : 1.4);
      halo.renderOrder = 3;
      group.add(target, halo);
      const materials = ownMaterials(node);
      glows.set(`${kind}:${unit.unitId}`, {
        current: 0,
        target: 0,
        color: palette.lit,
        apply(amount, color) {
          halo.material.color.copy(color);
          halo.material.opacity = 0.35 * amount;
          halo.visible = amount > 0.001;
          for (const material of materials) {
            material.emissive.copy(color);
            material.emissiveIntensity = 1.2 * amount;
          }
        },
      });
    }
  }
  for (const target of targets) target.updateMatrixWorld(true);

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 300);
  let viewport = { width: 1, height: 1 };
  let shown: Frame | undefined;
  let goal: Frame = { target: centre, height: 1 };
  let latest: SceneView = {
    marks: [],
    litUnits: [],
    riserLit: false,
    focusUnitId: null,
    reducedMotion: false,
  };
  let frameRequest = 0;
  let lastFrame = 0;

  function frameFor(focusUnitId: string | null): Frame {
    const unit = layout.units.find((candidate) => candidate.unitId === focusUnitId);
    const { target, frameWidth, frameHeight } = unit ? unit.camera : layout.overviewCamera;
    const aspect = viewport.width / viewport.height;
    return {
      target: new Vector3(...target),
      height: Math.max(frameHeight, frameWidth / aspect) / FILL,
    };
  }

  function setCamera(frame: Frame) {
    const width = (frame.height * viewport.width) / viewport.height;
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = frame.height / 2;
    camera.bottom = -frame.height / 2;
    camera.position.copy(frame.target).addScaledVector(VIEW, CAMERA_DISTANCE);
    camera.lookAt(frame.target);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  function placeLabels() {
    const lit = new Set(latest.litUnits.map((unit) => unit.unitId));
    for (const unit of layout.units) {
      const label = labels.get(unit.unitId);
      if (!label) continue;
      const { min, max } = unit.bounds;
      const { x, y } = new Vector3(min[0], max[1], min[2]).project(camera);
      const glow = glows.get(`unit:${unit.unitId}`);
      const shownUnit = groups.get(unit.unitId)?.visible ?? false;
      label.style.opacity = String(lit.has(unit.unitId) && shownUnit ? (glow?.current ?? 0) : 0);
      label.style.transform = `translate3d(${((x + 1) / 2) * viewport.width}px,${((1 - y) / 2) * viewport.height}px,0)`;
    }
  }

  function draw(now: number) {
    frameRequest = 0;
    const elapsed = lastFrame ? Math.min(250, now - lastFrame) : 16;
    const ease = (value: number, to: number, ms: number) => {
      if (latest.reducedMotion) return to;
      const next = value + (to - value) * (1 - Math.exp(-elapsed / ms));
      return Math.abs(to - next) < 0.001 ? to : next;
    };
    let moving = false;
    for (const glow of glows.values()) {
      glow.current = ease(glow.current, glow.target, 120);
      moving ||= glow.current !== glow.target;
      glow.apply(glow.current, glow.color);
    }
    const from = shown ?? goal;
    const travel = latest.reducedMotion ? 1 : 1 - Math.exp(-elapsed / 140);
    const target = from.target.clone().lerp(goal.target, travel);
    const height = from.height + (goal.height - from.height) * travel;
    const arrived =
      target.distanceTo(goal.target) < 0.005 && Math.abs(height - goal.height) < 0.005;
    shown = arrived ? goal : { target, height };
    moving ||= !arrived;
    setCamera(shown);
    renderer.render(scene, camera);
    placeLabels();
    lastFrame = moving ? now : 0;
    if (moving) frameRequest = requestAnimationFrame(draw);
  }

  function requestDraw() {
    frameRequest ||= requestAnimationFrame(draw);
  }

  function update(view: SceneView) {
    latest = view;
    const marked = new Map(
      view.marks.map((mark) => [`${mark.part.kind}:${mark.part.unitId}`, mark]),
    );
    const roles = new Map(view.litUnits.map((unit) => [unit.unitId, unit.role]));
    for (const [key, glow] of glows) {
      const mark = marked.get(key);
      const [kind, unitId = ""] = key.split(":");
      const role = roles.get(unitId);
      const lit =
        kind === "unit"
          ? role && palette.role[role]
          : kind === "riser" && view.riserLit && role
            ? palette.role.affected
            : undefined;
      glow.target = mark ? 1 : (lit?.amount ?? 0);
      if (mark) glow.color = palette.status[mark.status];
      else if (lit) glow.color = lit.color;
    }
    const focus = layout.units.find((unit) => unit.unitId === view.focusUnitId);
    for (const unit of layout.units) {
      const group = groups.get(unit.unitId);
      if (group) group.visible = !focus || unit.floor <= focus.floor;
    }
    goal = frameFor(view.focusUnitId);
    requestDraw();
  }

  const raycaster = new Raycaster();
  function pick(x: number, y: number): Part | null {
    raycaster.setFromCamera(
      new Vector2((x / viewport.width) * 2 - 1, 1 - (y / viewport.height) * 2),
      camera,
    );
    const focus = latest.focusUnitId;
    const partsHit = (objects: Object3D[]) =>
      raycaster
        .intersectObjects(objects, false)
        .flatMap((hit) => partOf.get(hit.object) ?? [])
        .filter((part) => groups.get(part.unitId)?.visible);
    const exact =
      focus === null ? undefined : partsHit(fittingMeshes).find((part) => part.unitId === focus);
    if (exact) return exact;
    const parts = partsHit(targets);
    const fitting = parts.find((part) => part.kind !== "unit" && part.unitId === focus);
    return fitting ?? parts.find((part) => part.kind === "unit") ?? null;
  }

  function resize() {
    viewport = { width: canvas.clientWidth || 1, height: canvas.clientHeight || 1 };
    renderer.setSize(viewport.width, viewport.height, false);
    goal = frameFor(latest.focusUnitId);
    shown = goal;
    requestDraw();
  }

  resize();
  return {
    update,
    pick,
    resize,
    dispose() {
      cancelAnimationFrame(frameRequest);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
