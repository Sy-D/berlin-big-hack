import {
  AlwaysStencilFunc,
  Box3,
  Camera,
  Color,
  DirectionalLight,
  Group,
  LineSegments,
  LoaderUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  MeshToonMaterial,
  NotEqualStencilFunc,
  PCFShadowMap,
  Quaternion,
  Raycaster,
  ReplaceStencilOp,
  Scene,
  Vector3,
  WebGLRenderer,
} from "three";
import type { Object3D, Texture } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { baked } from "./looks/baked";
import { flat } from "./looks/flat";
import { helperLayer } from "./looks/look";
import type { HaloStep, Look, LookRig } from "./looks/look";
import { ops } from "./looks/ops";
import { studio } from "./looks/studio";
import { assetIds, floorNames, looks, storeyHeight, views } from "./registry";
import type { AssetId, LookId, Tuning, ViewId } from "./registry";

const lookImplementations = {
  flat,
  studio,
  baked,
  textured: baked,
  ops,
} satisfies Record<LookId, Look>;
const signal = new Color(0xff6a1a);
const tweenMs = 650;
/** Half of a 44 px touch target: a tap this close to a small asset still selects it. */
const pickRadiusPx = 22;

export type Mount = { canvas: HTMLCanvasElement; label: HTMLElement };

type Size = { width: number; height: number };

/** What the drawn model carries. Measured on the loaded model, not read from the registry. */
export type Contents = {
  /** Ambient occlusion in the vertex colours. */
  vertexColours: boolean;
  /** The decoded lightmap image, or null when the materials have none. */
  lightMap: Size | null;
  /** One entry per decoded base colour image. */
  detailMaps: Size[];
};

export type Stage = {
  /**
   * Resolves with the model's contents once the look has drawn its first frame, or with null
   * when a newer call replaced it.
   */
  setLook(id: LookId, tuning: Tuning): Promise<Contents | null>;
  setTuning(tuning: Tuning): void;
  setView(id: ViewId): void;
  setSelection(asset: AssetId | null): void;
  setScope(widened: boolean): void;
  /** Redraws once, for example after the label text changed size. */
  invalidate(): void;
  dispose(): void;
};

type Pose = { position: Vector3; quaternion: Quaternion; projection: Matrix4 };

type Lit = MeshStandardMaterial | MeshLambertMaterial | MeshToonMaterial;

type Paint = {
  material: Lit | MeshBasicMaterial;
  color: Color;
  emissive: Color;
  emissiveIntensity: number;
};

type Halo = {
  group: Group;
  shells: Group[];
  /** Bounding box of the asset in its own space. */
  centre: Vector3;
  size: Vector3;
};

type Marker = { paints: Paint[]; halo: Halo; centre: Vector3; top: Vector3 };

type Surface = Mount & { renderer: WebGLRenderer; width: number; height: number };

type Dressed = {
  look: Look;
  apartment: Group;
  /** A copy of the unit one storey down, shown while the scope is widened. */
  lower: Group;
  rig: Group;
  lights: LookRig;
  groundY: number;
  markers: Map<AssetId, Marker>;
  lowerRiser: Marker;
  floors: Paint[];
  haloMaterials: MeshBasicMaterial[];
  poses: Record<ViewId, Pose>;
};

function readPose(camera: Camera): Pose {
  camera.updateWorldMatrix(true, false);
  return {
    position: new Vector3().setFromMatrixPosition(camera.matrixWorld),
    quaternion: new Quaternion().setFromRotationMatrix(camera.matrixWorld),
    projection: camera.projectionMatrix.clone(),
  };
}

function readPoses(apartment: Group) {
  const poseOf = (id: ViewId) => {
    const camera = apartment.getObjectByName(views[id].camera);
    if (!(camera instanceof Camera)) throw new Error(`The model has no camera ${views[id].camera}`);
    return readPose(camera);
  };
  const unit = poseOf("unit");
  return {
    unit,
    fault: poseOf("fault"),
    technician: poseOf("technician"),
    // Not in the GLB (assets3d/README.md): the Cam_Unit direction with room for a storey below.
    building: {
      position: unit.position.clone().setY(unit.position.y - storeyHeight / 2),
      quaternion: unit.quaternion.clone(),
      projection: new Matrix4().makeOrthographic(-8.2, 8.2, 6.15, -6.15, 0.05, 200),
    },
  };
}

function meshesOf(object: Object3D) {
  const meshes: Mesh[] = [];
  object.traverse((child) => {
    if (child instanceof Mesh) meshes.push(child);
  });
  return meshes;
}

function isLit(material: Mesh["material"]): material is Lit {
  return (
    material instanceof MeshStandardMaterial ||
    material instanceof MeshLambertMaterial ||
    material instanceof MeshToonMaterial
  );
}

function imageSize(texture: Texture | null): Size | null {
  const image = texture?.image;
  return image instanceof ImageBitmap || image instanceof HTMLImageElement
    ? { width: image.width, height: image.height }
    : null;
}

function measure(apartment: Group): Contents {
  let vertexColours = false;
  let lightMap: Size | null = null;
  // GLTFLoader gives each material its own Texture. The Source below them is one per image.
  const detailMaps = new Map<Texture["source"], Size>();
  for (const { geometry, material } of meshesOf(apartment)) {
    vertexColours ||= geometry.hasAttribute("color");
    if (!isLit(material)) continue;
    lightMap ??= imageSize(material.lightMap);
    const detail = imageSize(material.map);
    if (material.map && detail) detailMaps.set(material.map.source, detail);
  }
  return { vertexColours, lightMap, detailMaps: [...detailMaps.values()] };
}

/** Gives every mesh under `object` its own material, so one room or asset can change colour. */
function takePaints(object: Object3D): Paint[] {
  const paints: Paint[] = [];
  for (const mesh of meshesOf(object)) {
    const shared = mesh.material;
    if (shared instanceof MeshBasicMaterial) {
      const material = shared.clone();
      mesh.material = material;
      paints.push({
        material,
        color: material.color.clone(),
        emissive: new Color(0),
        emissiveIntensity: 0,
      });
    } else if (isLit(shared)) {
      const material = shared.clone();
      mesh.material = material;
      paints.push({
        material,
        color: material.color.clone(),
        emissive: material.emissive.clone(),
        emissiveIntensity: material.emissiveIntensity,
      });
    }
  }
  for (const { material } of paints) {
    material.stencilRef = 1;
    material.stencilFunc = AlwaysStencilFunc;
    material.stencilZPass = ReplaceStencilOp;
  }
  return paints;
}

function applyPaint(paint: Paint, tint: number, glow: number, mask: boolean) {
  const { material } = paint;
  material.color.copy(paint.color).lerp(signal, Math.min(1, tint));
  // A highlighted asset marks its visible pixels so the halo is drawn around it, not over it.
  material.stencilWrite = mask;
  if (material instanceof MeshBasicMaterial) return;
  material.emissive.copy(glow > 0 ? signal : paint.emissive);
  material.emissiveIntensity = glow > 0 ? glow : paint.emissiveIntensity;
}

/**
 * The halo is the asset's own geometry drawn again, a little larger each time, without a depth
 * test. The stencil keeps each pixel to the innermost ring that reaches it, so the rings read as
 * one glow, and it shows through walls.
 */
function buildHalo(asset: Object3D, materials: readonly MeshBasicMaterial[]): Halo {
  asset.updateWorldMatrix(true, true);
  const toAsset = asset.matrixWorld.clone().invert();
  const parts = meshesOf(asset).map((mesh) => ({
    geometry: mesh.geometry,
    placement: toAsset.clone().multiply(mesh.matrixWorld),
  }));
  const bounds = new Box3();
  for (const { geometry, placement } of parts) {
    geometry.computeBoundingBox();
    if (geometry.boundingBox) bounds.union(geometry.boundingBox.clone().applyMatrix4(placement));
  }

  const group = new Group();
  group.visible = false;
  const shells = materials.map((material, index) => {
    const shell = new Group();
    for (const { geometry, placement } of parts) {
      const mesh = new Mesh(geometry, material);
      mesh.applyMatrix4(placement);
      mesh.layers.set(helperLayer);
      mesh.renderOrder = 10 + index;
      mesh.frustumCulled = false;
      shell.add(mesh);
    }
    group.add(shell);
    return shell;
  });
  asset.add(group);
  return {
    group,
    shells,
    centre: bounds.getCenter(new Vector3()),
    size: bounds.getSize(new Vector3()).max(new Vector3(0.01, 0.01, 0.01)),
  };
}

function buildMarker(asset: Object3D, materials: readonly MeshBasicMaterial[]): Marker {
  const bounds = new Box3().setFromObject(asset);
  const centre = bounds.getCenter(new Vector3());
  return {
    paints: takePaints(asset),
    halo: buildHalo(asset, materials),
    centre,
    top: new Vector3(centre.x, bounds.max.y, centre.z),
  };
}

function haloMaterial(step: HaloStep) {
  return new MeshBasicMaterial({
    color: signal,
    transparent: true,
    opacity: step.opacity,
    depthTest: false,
    depthWrite: false,
    stencilWrite: true,
    stencilRef: 1,
    stencilFunc: NotEqualStencilFunc,
    stencilZPass: ReplaceStencilOp,
  });
}

function named(root: Group, name: string) {
  const object = root.getObjectByName(name);
  if (!object) throw new Error(`The model has no object ${name}`);
  return object;
}

function dress(id: LookId, apartment: Group): Dressed {
  const look = lookImplementations[id];
  const rig = new Group();
  const lights = look.dress(apartment, rig);
  const poses = readPoses(apartment);

  const lower = apartment.clone(true);
  lower.position.y = -storeyHeight;
  lower.visible = false;

  const haloMaterials = look.halo.map(haloMaterial);
  const markers = new Map<AssetId, Marker>();
  for (const assetId of assetIds) {
    markers.set(assetId, buildMarker(named(apartment, assetId), haloMaterials));
  }
  lower.updateMatrixWorld(true);
  return {
    look,
    apartment,
    lower,
    rig,
    lights,
    groundY: lights.ground?.position.y ?? 0,
    markers,
    lowerRiser: buildMarker(named(lower, "Asset_Riser"), haloMaterials),
    floors: [apartment, lower].flatMap((unit) =>
      floorNames.flatMap((name) => takePaints(named(unit, name))),
    ),
    haloMaterials,
    poses,
  };
}

function discard(dressed: Dressed) {
  for (const root of [dressed.apartment, dressed.lower, dressed.rig]) {
    root.removeFromParent();
    root.traverse((child) => {
      if (child instanceof DirectionalLight) child.dispose();
      if (!(child instanceof Mesh || child instanceof LineSegments)) return;
      child.geometry.dispose();
      const materials = [child.material].flat();
      for (const material of materials) {
        if (material instanceof MeshToonMaterial) material.gradientMap?.dispose();
        // Every switch parses the model again, so its textures go with it.
        if (isLit(material)) {
          material.lightMap?.dispose();
          material.map?.dispose();
        }
        material.dispose();
      }
    });
  }
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Throws when the browser cannot create a WebGL context. */
export function createStage(mounts: readonly Mount[], onPick: (asset: AssetId | null) => void) {
  const scene = new Scene();
  // A bare Camera with a hand-set projection: the presets mix orthographic and perspective
  // cameras, and blending their projection matrices tweens between the two kinds.
  const eye = new Camera();
  eye.layers.enable(helperLayer);
  const loader = new GLTFLoader();
  const raycaster = new Raycaster();
  const models = new Map<string, Promise<ArrayBuffer>>();
  const listeners = new AbortController();
  const surfaces: Surface[] = [];

  let dressed: Dressed | null = null;
  let tuning: Tuning = { light: 1, exposure: 1, highlight: 1 };
  let view: ViewId = "unit";
  let selection: AssetId | null = null;
  let widened = false;
  let tween: { from: Pose; to: Pose; start: number | null } | null = null;
  let frame = 0;
  let request = 0;
  let disposed = false;

  try {
    for (const mount of mounts) {
      const renderer = new WebGLRenderer({
        canvas: mount.canvas,
        antialias: true,
        alpha: true,
        stencil: true,
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.type = PCFShadowMap;
      // Sized here, not only by the observer below: a cached model can finish parsing before the
      // observer's first report, and the look must not count as drawn on a canvas with no size.
      const width = mount.canvas.clientWidth;
      const height = mount.canvas.clientHeight;
      renderer.setSize(width, height, false);
      surfaces.push({ ...mount, renderer, width, height });
    }
  } catch (error) {
    for (const { renderer } of surfaces) renderer.dispose();
    throw error;
  }

  const resizes = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const surface = surfaces.find(({ canvas }) => canvas === entry.target);
      if (!surface) continue;
      surface.width = entry.contentRect.width;
      surface.height = entry.contentRect.height;
      surface.renderer.setSize(surface.width, surface.height, false);
    }
    invalidate();
  });
  for (const surface of surfaces) {
    resizes.observe(surface.canvas);
    surface.canvas.addEventListener("click", (event) => onPick(pick(surface, event)), {
      signal: listeners.signal,
    });
  }

  function placeEye(pose: Pose) {
    eye.position.copy(pose.position);
    eye.quaternion.copy(pose.quaternion);
    eye.projectionMatrix.copy(pose.projection);
    eye.projectionMatrixInverse.copy(pose.projection).invert();
    eye.updateMatrixWorld(true);
  }

  function currentPose(): Pose {
    return {
      position: eye.position.clone(),
      quaternion: eye.quaternion.clone(),
      projection: eye.projectionMatrix.clone(),
    };
  }

  function advanceTween(now: number) {
    if (!tween) return;
    tween.start ??= now;
    const progress = Math.min(1, (now - tween.start) / tweenMs);
    const eased = easeInOut(progress);
    const { from, to } = tween;
    const projection = from.projection.clone();
    for (const [index, target] of to.projection.elements.entries()) {
      const start = from.projection.elements[index] ?? 0;
      projection.elements[index] = start + (target - start) * eased;
    }
    placeEye({
      position: from.position.clone().lerp(to.position, eased),
      quaternion: from.quaternion.clone().slerp(to.quaternion, eased),
      projection,
    });
    if (progress === 1) tween = null;
    else invalidate();
  }

  /** CSS pixels per metre at `point`, for the current camera and this surface. */
  function pixelsPerMetre(point: Vector3, surface: Surface) {
    const a = point.clone().project(eye);
    const up = new Vector3(0, 1, 0).applyQuaternion(eye.quaternion);
    const b = point.clone().add(up).project(eye);
    return Math.hypot(((b.x - a.x) * surface.width) / 2, ((b.y - a.y) * surface.height) / 2) || 1;
  }

  function toCanvas(point: Vector3, surface: Surface) {
    const projected = point.clone().project(eye);
    return {
      x: (projected.x * 0.5 + 0.5) * surface.width,
      y: (-projected.y * 0.5 + 0.5) * surface.height,
      inView: Math.abs(projected.x) <= 1 && Math.abs(projected.y) <= 1 && projected.z < 1,
    };
  }

  function litMarkers(scenery: Dressed) {
    const lit: Marker[] = [];
    for (const [assetId, marker] of scenery.markers) {
      if (assetId === selection || (widened && assetId === "Asset_Riser")) lit.push(marker);
    }
    if (widened) lit.push(scenery.lowerRiser);
    return lit;
  }

  function refreshHighlights() {
    if (!dressed) return;
    const { look, markers, lowerRiser, floors, lower, lights, groundY, haloMaterials } = dressed;
    const strength = tuning.highlight;
    const lit = new Set(litMarkers(dressed));
    for (const marker of [...markers.values(), lowerRiser]) {
      const on = lit.has(marker) && strength > 0;
      marker.halo.group.visible = on;
      for (const paint of marker.paints) {
        applyPaint(
          paint,
          on ? look.tint.asset * strength : 0,
          on ? look.tint.emissive * strength : 0,
          on,
        );
      }
    }
    for (const paint of floors) {
      applyPaint(
        paint,
        widened ? look.tint.floor * strength : 0,
        widened ? look.tint.emissive * 0.3 * strength : 0,
        false,
      );
    }
    for (const [index, material] of haloMaterials.entries()) {
      material.opacity = Math.min(1, (look.halo[index]?.opacity ?? 0) * strength);
    }
    lower.visible = widened;
    if (lights.ground) lights.ground.position.y = groundY - (widened ? storeyHeight : 0);
  }

  function fitHalo({ halo, centre }: Marker, surface: Surface, steps: readonly HaloStep[]) {
    const metresPerPixel = (0.6 + 0.4 * tuning.highlight) / pixelsPerMetre(centre, surface);
    for (const [index, shell] of halo.shells.entries()) {
      const reach = (steps[index]?.px ?? 0) * metresPerPixel * 2;
      shell.scale.set(
        (halo.size.x + reach) / halo.size.x,
        (halo.size.y + reach) / halo.size.y,
        (halo.size.z + reach) / halo.size.z,
      );
      shell.position.set(
        halo.centre.x * (1 - shell.scale.x),
        halo.centre.y * (1 - shell.scale.y),
        halo.centre.z * (1 - shell.scale.z),
      );
    }
  }

  function placeLabel(surface: Surface, scenery: Dressed) {
    const { label } = surface;
    const anchorId = selection ?? (widened ? "Asset_Riser" : null);
    const anchor = anchorId ? scenery.markers.get(anchorId) : undefined;
    const spot = anchor ? toCanvas(anchor.top, surface) : null;
    // Set through the CSSOM, which the strict style-src policy allows.
    label.style.visibility = spot?.inView ? "visible" : "hidden";
    if (!spot?.inView) return;
    const gap = 12;
    const x = Math.min(
      Math.max(spot.x - label.offsetWidth / 2, 4),
      surface.width - label.offsetWidth - 4,
    );
    const y = Math.max(spot.y - label.offsetHeight - gap, 4);
    label.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  function draw() {
    if (!dressed) return;
    const lit = litMarkers(dressed);
    for (const surface of surfaces) {
      if (surface.width === 0) continue;
      for (const marker of lit) fitHalo(marker, surface, dressed.look.halo);
      surface.renderer.render(scene, eye);
      placeLabel(surface, dressed);
    }
  }

  function invalidate() {
    if (frame !== 0 || disposed) return;
    frame = requestAnimationFrame((now) => {
      frame = 0;
      advanceTween(now);
      draw();
    });
  }

  function pick(surface: Surface, event: MouseEvent): AssetId | null {
    if (!dressed) return null;
    const bounds = surface.canvas.getBoundingClientRect();
    const x = event.clientX - bounds.left;
    const y = event.clientY - bounds.top;
    const ndcX = (x / bounds.width) * 2 - 1;
    const ndcY = 1 - (y / bounds.height) * 2;
    const { origin, direction } = raycaster.ray;
    origin.set(ndcX, ndcY, -1).unproject(eye);
    direction.set(ndcX, ndcY, 1).unproject(eye).sub(origin).normalize();
    const hit = raycaster.intersectObject(dressed.apartment, true)[0];
    for (let node = hit?.object ?? null; node; node = node.parent) {
      const { name } = node;
      const assetId = assetIds.find((candidate) => candidate === name);
      if (assetId) return assetId;
    }
    let nearest: AssetId | null = null;
    let nearestPx = pickRadiusPx;
    for (const [assetId, marker] of dressed.markers) {
      const spot = toCanvas(marker.centre, surface);
      const distance = Math.hypot(spot.x - x, spot.y - y);
      if (spot.inView && distance < nearestPx) {
        nearest = assetId;
        nearestPx = distance;
      }
    }
    return nearest;
  }

  function loadModel(url: string) {
    let model = models.get(url);
    if (!model) {
      model = fetch(url).then((response) => {
        if (!response.ok) throw new Error(`${response.status} for ${url}`);
        return response.arrayBuffer();
      });
      models.set(url, model);
      model.catch(() => models.delete(url));
    }
    return model;
  }

  const stage: Stage = {
    async setLook(id, nextTuning) {
      request += 1;
      const ticket = request;
      const url = looks[id].model;
      // The folder of the model, so the loader finds the images a GLB names by relative URI.
      const { scene: apartment } = await loader.parseAsync(
        await loadModel(url),
        LoaderUtils.extractUrlBase(url),
      );
      if (ticket !== request || disposed) return null;

      if (dressed) discard(dressed);
      dressed = dress(id, apartment);
      scene.add(dressed.apartment, dressed.lower, dressed.rig);
      for (const { renderer } of surfaces) {
        renderer.toneMapping = dressed.look.toneMapping;
        renderer.shadowMap.enabled = dressed.look.shadows;
      }
      tween = null;
      placeEye(dressed.poses[view]);
      stage.setTuning(nextTuning);
      draw();
      return measure(dressed.apartment);
    },
    setTuning(next) {
      tuning = next;
      dressed?.lights.setLight(tuning.light, [dressed.apartment, dressed.lower]);
      for (const { renderer } of surfaces) renderer.toneMappingExposure = tuning.exposure;
      refreshHighlights();
      invalidate();
    },
    setView(id) {
      if (id === view) return;
      view = id;
      if (!dressed) return;
      const to = dressed.poses[id];
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        tween = null;
        placeEye(to);
      } else {
        tween = { from: currentPose(), to, start: null };
      }
      invalidate();
    },
    setSelection(asset) {
      selection = asset;
      refreshHighlights();
      invalidate();
    },
    setScope(next) {
      widened = next;
      refreshHighlights();
      invalidate();
    },
    invalidate,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      listeners.abort();
      resizes.disconnect();
      if (dressed) discard(dressed);
      for (const { renderer } of surfaces) renderer.dispose();
    },
  };
  return stage;
}
