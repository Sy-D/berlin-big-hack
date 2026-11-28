// Lazy chunk. One WebGL context renders every 3D view on the page and copies each frame
// into a plain 2D canvas, so the page never holds more than one GPU context.
import type { Bounds } from "@spare-key/building";
import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  OrthographicCamera,
  PCFShadowMap,
  Quaternion,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Lighting, ViewName } from "./demo";
import { demoLayout as layout } from "./layout.gen";

const glowColor = new Color("#ff8a2a");
const floorGlow = new Color("#ffb066");

export type Stage = {
  draw: (canvas: HTMLCanvasElement, view: ViewName, lighting: Lighting) => void;
};

type Frame = {
  position: Vector3;
  quaternion: Quaternion;
  /** Half the frame width and height, in metres. */
  halfWidth: number;
  halfHeight: number;
};

function glowable(root: Object3D): MeshStandardMaterial[] {
  const materials: MeshStandardMaterial[] = [];
  root.traverse((node) => {
    if (!(node instanceof Mesh) || !(node.material instanceof MeshStandardMaterial)) return;
    const material = node.material.clone();
    node.material = material;
    materials.push(material);
  });
  return materials;
}

function setGlow(materials: MeshStandardMaterial[], color: Color, amount: number) {
  for (const material of materials) {
    material.emissive.copy(color);
    material.emissiveIntensity = amount;
  }
}

function lightRig(span: number) {
  const rig = new Group();
  rig.add(new HemisphereLight("#fffaf2", "#b9aea0", 2.5));
  const sun = new DirectionalLight("#fff4e6", 2.6);
  sun.position.set(-0.6 * span, 1.6 * span, 0.9 * span);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -span;
  sun.shadow.camera.right = span;
  sun.shadow.camera.top = span;
  sun.shadow.camera.bottom = -span;
  sun.shadow.camera.far = span * 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  sun.shadow.radius = 4;
  rig.add(sun);
  return { rig, sun };
}

function box({ min, max }: Bounds, material: Material) {
  const mesh = new Mesh(
    new BoxGeometry(max[0] - min[0], max[1] - min[1], max[2] - min[2]),
    material,
  );
  mesh.position.set((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function frameFromCamera(root: Object3D, name: string, zoom: number): Frame {
  const camera = root.getObjectByName(name);
  if (!(camera instanceof OrthographicCamera)) throw new Error(`Missing camera ${name}`);
  return {
    position: camera.getWorldPosition(new Vector3()),
    quaternion: camera.getWorldQuaternion(new Quaternion()),
    halfWidth: camera.right * zoom,
    halfHeight: camera.top * zoom,
  };
}

/** Returns null when the browser cannot give the page a WebGL2 context; the page keeps its stills. */
export async function createStage(): Promise<Stage | null> {
  const output = document.createElement("canvas");
  const context = output.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return null;

  const renderer = new WebGLRenderer({ canvas: output, context, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const gltf = await new GLTFLoader().loadAsync("/models/apartment.glb");
  const apartment = gltf.scene;
  apartment.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
  });
  apartment.updateMatrixWorld(true);

  // Interior views: the full hero apartment.
  const apartmentScene = new Scene();
  const apartmentRiser = apartment.getObjectByName("Asset_Riser");
  if (!apartmentRiser) throw new Error("Missing Asset_Riser");
  const apartmentRiserGlow = glowable(apartmentRiser);
  apartmentScene.add(apartment, lightRig(9).rig);
  const frames = {
    apartment: frameFromCamera(apartment, "Cam_Unit", 1),
    fault: frameFromCamera(apartment, "Cam_Fault_Bathroom", 1),
  };

  // Building view: procedural shell from @spare-key/building (see layout.gen.ts), interiors instanced from the GLB.
  const buildingScene = new Scene();
  const slabMaterial = new MeshStandardMaterial({ color: "#d8d2c9", roughness: 0.9 });
  const wallMaterial = new MeshStandardMaterial({ color: "#efebe5", roughness: 0.95 });
  for (const slab of layout.slabs) buildingScene.add(box(slab.bounds, slabMaterial));
  for (const wall of layout.cutaway.walls) buildingScene.add(box(wall.bounds, wallMaterial));

  // Units 4 and 7 get their own materials so only they warm up when their guests report.
  const reportingUnits = new Set(["4", "7"]);
  const unitMaterials = new Map<string, MeshStandardMaterial[]>();
  for (const unit of layout.units) {
    const interior = apartment.clone();
    const replaced = interior.children.filter(
      (child) => child.name.startsWith("Shell_") || child.name === "Asset_Riser",
    );
    for (const child of replaced) child.removeFromParent();
    if (reportingUnits.has(unit.unitId)) unitMaterials.set(unit.unitId, glowable(interior));
    interior.position.set(...unit.transform.position);
    interior.rotation.y = unit.transform.rotationY;
    buildingScene.add(interior);
  }

  const riserTemplate = apartmentRiser.clone();
  const riserSegments: MeshStandardMaterial[][] = [];
  // The slabs above hide the lower storeys' pipe, so a lit riser also draws as an x-ray line.
  const xrayGeometry = new CylinderGeometry(0.1, 0.1, 1, 12);
  const xrays: MeshBasicMaterial[] = [];
  for (const asset of layout.sharedAssets) {
    for (const segment of asset.segments) {
      const riser = riserTemplate.clone();
      riser.position.set(...segment.center);
      riser.quaternion.identity();
      // At building scale a 11 cm pipe disappears; draw it three times as thick.
      riser.scale.set(3, 1, 3);
      riserSegments.push(glowable(riser));
      const xray = new MeshBasicMaterial({ color: glowColor, transparent: true, depthTest: false });
      const line = new Mesh(xrayGeometry, xray);
      line.position.set(...segment.center);
      line.scale.y = segment.end[1] - segment.start[1];
      line.renderOrder = 1;
      xrays.push(xray);
      buildingScene.add(riser, line);
    }
  }
  const { min, max } = layout.bounds;
  const span = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const buildingRig = lightRig(span);
  buildingRig.sun.target.position.set((min[0] + max[0]) / 2, 0, (min[2] + max[2]) / 2);
  buildingScene.add(buildingRig.rig, buildingRig.sun.target);

  const preset = layout.overviewCamera;
  const buildingCamera = new OrthographicCamera();
  buildingCamera.position.set(...preset.position);
  buildingCamera.up.set(0, 1, 0);
  buildingCamera.lookAt(...preset.target);
  const buildingFrame: Frame = {
    position: buildingCamera.position.clone(),
    quaternion: buildingCamera.quaternion.clone(),
    halfWidth: preset.frameWidth / 2,
    halfHeight: preset.frameHeight / 2,
  };

  const camera = new OrthographicCamera();
  const targets = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();

  function light({ first, second, riser }: Lighting) {
    setGlow(unitMaterials.get("4") ?? [], floorGlow, 0.32 * first);
    setGlow(unitMaterials.get("7") ?? [], floorGlow, 0.32 * second);
    riserSegments.forEach((materials, floor) => {
      const lit = Math.min(1, Math.max(0, riser * riserSegments.length - floor));
      setGlow(materials, glowColor, 1.6 * lit);
      const xray = xrays[floor];
      if (xray) {
        xray.opacity = 0.75 * lit;
        xray.visible = lit > 0;
      }
    });
    setGlow(apartmentRiserGlow, glowColor, 1.6 * riser);
  }

  function draw(canvas: HTMLCanvasElement, view: ViewName, lighting: Lighting) {
    const ratio = Math.min(window.devicePixelRatio, 2);
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const size = renderer.getDrawingBufferSize(new Vector2());
    if (size.x !== width || size.y !== height) renderer.setSize(width, height, false);

    const frame = view === "building" ? buildingFrame : frames[view];
    const aspect = width / height;
    const halfHeight = Math.max(frame.halfHeight, frame.halfWidth / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.near = 0.05;
    camera.far = 200;
    camera.position.copy(frame.position);
    camera.quaternion.copy(frame.quaternion);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);

    light(lighting);
    renderer.render(view === "building" ? buildingScene : apartmentScene, camera);

    let target = targets.get(canvas);
    if (!target) {
      target = canvas.getContext("2d") ?? undefined;
      if (!target) return;
      targets.set(canvas, target);
    }
    target.clearRect(0, 0, width, height);
    target.drawImage(output, 0, 0);
  }

  return { draw };
}
