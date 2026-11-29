import * as THREE from 'three';
import { LINDENHOF_SPEC } from '../lindenhofData';
import type { SunAndSkyState } from '../dayNight';
import type {
  BuildingId,
  CaseVisualState,
  NavLevel,
  ReplaySnapshot,
  TwinBuildingSpec,
  TwinUnitSpec,
} from '../types';
import { createProceduralTextures, type ProceduralTextureSet } from './textures';

export interface TwinAnchor {
  id: string;
  kind: 'building' | 'unit' | 'equipment' | 'gate' | 'building_door';
  buildingId?: BuildingId;
  unitId?: string;
  equipmentId?: string;
  label: string;
  object: THREE.Object3D;
}

export interface CameraPose {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export interface TwinSceneHandle {
  scene: THREE.Scene;
  root: THREE.Group;
  textures: ProceduralTextureSet;
  interactables: THREE.Object3D[];
  anchors: TwinAnchor[];
  sunLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  courtyardLights: THREE.PointLight[];
  updateFromSnapshot: (
    snapshot: ReplaySnapshot,
    nav: {
      level: NavLevel;
      buildingId: BuildingId | null;
      unitId: string | null;
      equipmentId: string | null;
      explodedFactor: number;
      focusedFloor: number | null;
    },
    elapsedSec: number,
    reducedMotion: boolean,
  ) => void;
  updateLighting: (sky: SunAndSkyState) => void;
  getCameraPoseForNav: (nav: {
    level: NavLevel;
    buildingId: BuildingId | null;
    unitId: string | null;
    equipmentId: string | null;
    explodedFactor?: number;
  }) => CameraPose;
  dispose: () => void;
}

const STATE_COLOR_HEX: Record<CaseVisualState, number> = {
  red: 0xe5484d,
  amber: 0xe69a0e,
  green: 0x18a058,
  blue: 0x2f6fed,
  violet: 0x6d3fc0,
  neutral: 0x9b958b,
};

interface UnitRuntimeRef {
  spec: TwinUnitSpec;
  group: THREE.Group;
  exteriorShell: THREE.Group;
  ceilingCap: THREE.Mesh;
  interiorGlowMat: THREE.MeshStandardMaterial;
  windowGlowMat: THREE.MeshStandardMaterial;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  unitLight: THREE.PointLight;
  portableHeaterGroup?: THREE.Group;
  boilerLedMat?: THREE.MeshStandardMaterial;
  lockBadgeMat: THREE.MeshStandardMaterial;
}

interface BuildingRuntimeRef {
  spec: TwinBuildingSpec;
  group: THREE.Group;
  floorGroups: THREE.Group[];
  roofGroup: THREE.Group;
  anchorObj: THREE.Object3D;
  outlineGroup?: THREE.Group;
  outlineMat?: THREE.LineDashedMaterial;
}

// Pre-allocated scratch objects to guarantee zero GC allocations in frame updates
const _scratchColor = new THREE.Color();
const _scratchWorldPos = new THREE.Vector3();

export function buildLindenhofScene(
  maxAnisotropy: number,
  enableShadows: boolean,
): TwinSceneHandle {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  root.name = 'LindenhofRoot';
  scene.add(root);

  const textures = createProceduralTextures(maxAnisotropy);
  const interactables: THREE.Object3D[] = [];
  const anchors: TwinAnchor[] = [];
  const disposables: { dispose: () => void }[] = [textures];

  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Shared Architectural Maquette Materials
  const wallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1ece2,
      map: textures.plasterMap,
      roughnessMap: textures.plasterRoughness,
      roughness: 0.86,
      metalness: 0.02,
    }),
  );

  const unlabelledWallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe7e2d8,
      map: textures.plasterMap,
      roughness: 0.9,
      metalness: 0.02,
    }),
  );

  const plinthMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2a2926,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );

  const roofMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5c473f,
      roughness: 0.84,
      metalness: 0.05,
    }),
  );

  const woodMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xb78b5e,
      roughness: 0.68,
      metalness: 0.04,
    }),
  );

  const floorParquetMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.parquetMap,
      roughness: 0.72,
      metalness: 0.04,
    }),
  );

  const tileFloorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd9dee3,
      roughness: 0.45,
      metalness: 0.08,
    }),
  );

  const metalDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x353942,
      roughness: 0.38,
      metalness: 0.72,
    }),
  );

  const copperMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xc27c4a,
      roughness: 0.3,
      metalness: 0.85,
    }),
  );

  const fabricMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd7d2c8,
      roughness: 0.92,
      metalness: 0.0,
    }),
  );

  const accentPillowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x5d6775,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );

  const contactShadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    }),
  );

  const addContactShadow = (
    parent: THREE.Object3D,
    x: number,
    z: number,
    rx: number,
    rz: number,
    y = 0.02,
  ) => {
    const geo = track(new THREE.PlaneGeometry(rx, rz));
    const mesh = new THREE.Mesh(geo, contactShadowMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    parent.add(mesh);
  };

  // Lighting Setup
  const hemiLight = new THREE.HemisphereLight(0xf5cba0, 0x3f3831, 0.8);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffb86b, 2.0);
  sunLight.position.set(22, 16, 20);
  if (enableShadows) {
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 90;
    sunLight.shadow.camera.left = -24;
    sunLight.shadow.camera.right = 24;
    sunLight.shadow.camera.top = 24;
    sunLight.shadow.camera.bottom = -24;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
  }
  scene.add(sunLight);

  const fillLight = new THREE.DirectionalLight(0x8fb0db, 0.45);
  fillLight.position.set(-20, 14, -18);
  scene.add(fillLight);

  // -------------------------------------------------------
  // 1. ARCHITECTURAL BASE PLINTH, STREET & GREEN COURTYARD
  // -------------------------------------------------------
  const groundGroup = new THREE.Group();
  root.add(groundGroup);

  // Surrounding soft infinity floor
  const outerGroundGeo = track(new THREE.CircleGeometry(65, 48));
  const outerGroundMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b1c22,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const outerGround = new THREE.Mesh(outerGroundGeo, outerGroundMat);
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.y = -0.58;
  outerGround.receiveShadow = enableShadows;
  groundGroup.add(outerGround);

  // Maquette plinth slab (grounded cleanly)
  const plinthGeo = track(new THREE.BoxGeometry(31, 0.56, 33));
  const plinthMesh = new THREE.Mesh(plinthGeo, plinthMat);
  plinthMesh.position.set(-0.2, -0.28, -1.0);
  plinthMesh.receiveShadow = enableShadows;
  groundGroup.add(plinthMesh);

  // Courtyard cobblestone bed
  const courtGeo = track(new THREE.BoxGeometry(28.4, 0.06, 26.2));
  const courtMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.courtyardMap,
      bumpMap: textures.courtyardBump,
      bumpScale: 0.03,
      roughness: 0.88,
      metalness: 0.02,
    }),
  );
  const courtMesh = new THREE.Mesh(courtGeo, courtMat);
  courtMesh.position.set(-0.2, 0.01, -1.5);
  courtMesh.receiveShadow = enableShadows;
  groundGroup.add(courtMesh);

  // Berlin street sidewalk strip in front of Vorderhaus (Z > 10)
  const streetGeo = track(new THREE.BoxGeometry(29.8, 0.07, 4.4));
  const streetMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b3d43,
      roughness: 0.92,
      metalness: 0.04,
    }),
  );
  const streetMesh = new THREE.Mesh(streetGeo, streetMat);
  streetMesh.position.set(-0.2, 0.015, 13.0);
  streetMesh.receiveShadow = enableShadows;
  groundGroup.add(streetMesh);

  // Green planted courtyard lawn patches (between Vorderhaus & Hinterhaus)
  const lawnMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x4c6b43,
      roughness: 0.94,
      metalness: 0.0,
    }),
  );
  const lawnCoords: [number, number, number, number][] = [
    [-5.8, -4.4, 7.6, 5.2],
    [4.4, 1.4, 6.4, 4.8],
    [-9.5, -10.8, 5.0, 5.0],
  ];
  lawnCoords.forEach(([x, z, w, d]) => {
    const lawn = new THREE.Mesh(track(new THREE.BoxGeometry(w, 0.06, d)), lawnMat);
    lawn.position.set(x, 0.05, z);
    lawn.receiveShadow = enableShadows;
    groundGroup.add(lawn);
  });

  // Procedural multi-part Courtyard Trees
  const trunkMat = track(
    new THREE.MeshStandardMaterial({ color: 0x5c4636, roughness: 0.9, metalness: 0.0 }),
  );
  const foliageMat1 = track(
    new THREE.MeshStandardMaterial({ color: 0x5a7d4a, roughness: 0.88, metalness: 0.0 }),
  );
  const foliageMat2 = track(
    new THREE.MeshStandardMaterial({ color: 0x6f9458, roughness: 0.85, metalness: 0.0 }),
  );

  const buildTree = (x: number, z: number, scale = 1) => {
    const tree = new THREE.Group();
    tree.position.set(x, 0.06, z);

    const trunk = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.11 * scale, 0.18 * scale, 1.9 * scale, 8)),
      trunkMat,
    );
    trunk.position.y = 0.95 * scale;
    trunk.castShadow = enableShadows;
    tree.add(trunk);

    const crownSpecs: [number, number, number, number, THREE.Material][] = [
      [0, 2.35 * scale, 0, 1.1 * scale, foliageMat1],
      [-0.48 * scale, 2.05 * scale, 0.32 * scale, 0.78 * scale, foliageMat2],
      [0.45 * scale, 2.15 * scale, -0.35 * scale, 0.82 * scale, foliageMat1],
      [0.12 * scale, 2.9 * scale, 0.15 * scale, 0.72 * scale, foliageMat2],
    ];
    crownSpecs.forEach(([cx, cy, cz, r, mat]) => {
      const puff = new THREE.Mesh(track(new THREE.IcosahedronGeometry(r, 1)), mat);
      puff.position.set(cx, cy, cz);
      puff.castShadow = enableShadows;
      puff.receiveShadow = enableShadows;
      tree.add(puff);
    });

    addContactShadow(groundGroup, x, z, 2.8 * scale, 2.8 * scale, 0.085);
    groundGroup.add(tree);
  };

  buildTree(-4.2, -3.5, 1.1);
  buildTree(-7.6, -5.3, 0.88);
  buildTree(4.6, 1.5, 1.05);
  buildTree(-9.8, -11.0, 0.95);

  // Courtyard Garden Wall & Property Gate (sml-66f47d830895) + Bike Room
  const gardenWallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd8d1c4,
      map: textures.plasterMap,
      roughness: 0.88,
    }),
  );
  // Wall segment right of Vorderhaus connecting to gate
  const gatePostLeft = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 2.5, 0.45)), gardenWallMat);
  gatePostLeft.position.set(2.55, 1.25, 10.7);
  gatePostLeft.castShadow = enableShadows;
  groundGroup.add(gatePostLeft);

  const gatePostRight = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 2.5, 0.45)), gardenWallMat);
  gatePostRight.position.set(4.55, 1.25, 10.7);
  gatePostRight.castShadow = enableShadows;
  groundGroup.add(gatePostRight);

  const gateLintel = new THREE.Mesh(track(new THREE.BoxGeometry(2.6, 0.35, 0.55)), gardenWallMat);
  gateLintel.position.set(3.55, 2.55, 10.7);
  gateLintel.castShadow = enableShadows;
  groundGroup.add(gateLintel);

  // Wrought-iron gate bars
  const gateGroup = new THREE.Group();
  gateGroup.position.set(3.55, 0, 10.7);
  for (let i = -3; i <= 3; i++) {
    const bar = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.03, 0.03, 2.15, 6)),
      metalDarkMat,
    );
    bar.position.set(i * 0.23, 1.1, 0);
    gateGroup.add(bar);
  }
  const gateCross = new THREE.Mesh(track(new THREE.BoxGeometry(1.75, 0.08, 0.06)), metalDarkMat);
  gateCross.position.set(0, 1.2, 0);
  gateGroup.add(gateCross);

  // Gate smart lock hitbox + sensor box
  const gateLockMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x18a058,
      emissive: 0x18a058,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    }),
  );
  const gateLockBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.34, 0.16)), gateLockMat);
  gateLockBox.position.set(0.95, 1.35, 0.15);
  gateLockBox.userData = { kind: 'gate', id: 'sml-66f47d830895' };
  gateGroup.add(gateLockBox);
  interactables.push(gateLockBox);

  const gateAnchor = new THREE.Object3D();
  gateAnchor.position.set(3.55, 2.1, 10.7);
  groundGroup.add(gateAnchor);
  anchors.push({
    id: 'gate-lock',
    kind: 'gate',
    equipmentId: 'sml-66f47d830895',
    label: 'Gate Lock · sml-66f47d830895',
    object: gateAnchor,
  });
  groundGroup.add(gateGroup);

  // Bike room (courtyard, left of gate, mentioned in Daniel's key box flow)
  const bikeRoom = new THREE.Group();
  bikeRoom.position.set(8.6, 0.04, 6.2);
  const bikeBody = new THREE.Mesh(track(new THREE.BoxGeometry(3.4, 2.3, 2.8)), gardenWallMat);
  bikeBody.position.y = 1.15;
  bikeBody.castShadow = enableShadows;
  bikeBody.receiveShadow = enableShadows;
  bikeRoom.add(bikeBody);
  const bikeRoof = new THREE.Mesh(track(new THREE.BoxGeometry(3.7, 0.16, 3.1)), roofMat);
  bikeRoof.position.y = 2.38;
  bikeRoom.add(bikeRoof);
  const bikeDoor = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 1.9, 0.1)), woodMat);
  bikeDoor.position.set(-0.5, 0.95, 1.41);
  bikeRoom.add(bikeDoor);
  addContactShadow(groundGroup, 8.6, 6.2, 4.2, 3.6, 0.045);
  groundGroup.add(bikeRoom);

  // Courtyard warm lantern lights
  const courtyardLights: THREE.PointLight[] = [];
  const lanternCoords: [number, number][] = [
    [3.55, 9.8],
    [-0.5, -1.5],
    [4.6, -2.5],
  ];
  lanternCoords.forEach(([lx, lz]) => {
    const post = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.05, 0.07, 2.3, 8)),
      metalDarkMat,
    );
    post.position.set(lx, 1.15, lz);
    groundGroup.add(post);

    const bulb = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.14, 10, 10)),
      track(
        new THREE.MeshStandardMaterial({
          color: 0xffd599,
          emissive: 0xffb35c,
          emissiveIntensity: 0.8,
        }),
      ),
    );
    bulb.position.set(lx, 2.35, lz);
    groundGroup.add(bulb);

    const pt = new THREE.PointLight(0xffbe73, 0.8, 12, 1.7);
    pt.position.set(lx, 2.35, lz);
    groundGroup.add(pt);
    courtyardLights.push(pt);
  });

  // -------------------------------------------------------
  // 2. PROCEDURAL UNIT & BUILDING ASSEMBLIES
  // -------------------------------------------------------
  const buildingRefs: Record<BuildingId, BuildingRuntimeRef> = {} as Record<
    BuildingId,
    BuildingRuntimeRef
  >;
  const unitRefs: Record<string, UnitRuntimeRef> = {};

  const buildFurnitureMesh = (
    item: TwinUnitSpec['furniture'][number],
  ): THREE.Group => {
    const fg = new THREE.Group();
    fg.position.set(item.x, 0.06, item.z);
    if (item.rotationY) fg.rotation.y = item.rotationY;

    if (item.kind === 'bed') {
      const frame = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width, item.height * 0.55, item.depth)),
        woodMat,
      );
      frame.position.y = item.height * 0.275;
      fg.add(frame);

      const mattress = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width * 0.92, item.height * 0.45, item.depth * 0.92)),
        fabricMat,
      );
      mattress.position.y = item.height * 0.65;
      fg.add(mattress);

      const pillow = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width * 0.72, 0.14, 0.38)),
        accentPillowMat,
      );
      pillow.position.set(0, item.height * 0.92, -item.depth * 0.32);
      fg.add(pillow);
    } else if (item.kind === 'crib') {
      const base = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width, 0.24, item.depth)),
        woodMat,
      );
      base.position.y = 0.22;
      fg.add(base);
      const rail = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width * 0.95, 0.45, item.depth * 0.95)),
        fabricMat,
      );
      rail.position.y = 0.45;
      fg.add(rail);
    } else if (item.kind === 'sofa') {
      const seat = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width, item.height * 0.52, item.depth)),
        accentPillowMat,
      );
      seat.position.y = item.height * 0.26;
      fg.add(seat);
      const back = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width, item.height * 0.52, item.depth * 0.25)),
        accentPillowMat,
      );
      back.position.set(0, item.height * 0.68, -item.depth * 0.37);
      fg.add(back);
    } else if (item.kind === 'table') {
      const top = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width, 0.06, item.depth)),
        woodMat,
      );
      top.position.y = item.height - 0.03;
      fg.add(top);
      const legOffsets: [number, number][] = [
        [-item.width * 0.4, -item.depth * 0.4],
        [item.width * 0.4, -item.depth * 0.4],
        [-item.width * 0.4, item.depth * 0.4],
        [item.width * 0.4, item.depth * 0.4],
      ];
      legOffsets.forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.06, item.height - 0.06, 0.06)),
          metalDarkMat,
        );
        leg.position.set(lx, (item.height - 0.06) / 2, lz);
        fg.add(leg);
      });
    } else if (item.kind === 'counter') {
      const body = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width, item.height, item.depth)),
        fabricMat,
      );
      body.position.y = item.height / 2;
      fg.add(body);
      const top = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width + 0.04, 0.05, item.depth + 0.04)),
        metalDarkMat,
      );
      top.position.y = item.height + 0.02;
      fg.add(top);
    } else if (item.kind === 'shower') {
      const tray = new THREE.Mesh(
        track(new THREE.BoxGeometry(item.width, 0.09, item.depth)),
        tileFloorMat,
      );
      tray.position.y = 0.045;
      fg.add(tray);
      const glass = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.04, 1.85, item.depth)),
        track(
          new THREE.MeshStandardMaterial({
            color: 0xaad4ec,
            transparent: true,
            opacity: 0.35,
            roughness: 0.15,
          }),
        ),
      );
      glass.position.set(-item.width / 2, 0.95, 0);
      fg.add(glass);
    }
    return fg;
  };

  const buildEquipmentAssembly = (
    unit: TwinUnitSpec,
    eq: TwinUnitSpec['equipment'][number],
    unitGroup: THREE.Group,
  ): {
    portableHeaterGroup?: THREE.Group;
    boilerLedMat?: THREE.MeshStandardMaterial;
    lockBadgeMat?: THREE.MeshStandardMaterial;
  } => {
    const eqGroup = new THREE.Group();
    eqGroup.position.set(eq.localPos[0], eq.localPos[1], eq.localPos[2]);
    let portableHeaterGroup: THREE.Group | undefined;
    let boilerLedMat: THREE.MeshStandardMaterial | undefined;
    let lockBadgeMat: THREE.MeshStandardMaterial | undefined;

    if (eq.kind === 'boiler') {
      // Vaillant 2009 wall-mounted gas boiler
      const chassis = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.56, 0.88, 0.36)),
        track(new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.35, metalness: 0.1 })),
      );
      chassis.userData = { kind: 'equipment', unitId: unit.id, equipmentId: eq.id };
      interactables.push(chassis);
      eqGroup.add(chassis);

      // Flue pipe going up
      const flue = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.08, 0.08, 0.9, 10)),
        metalDarkMat,
      );
      flue.position.y = 0.82;
      eqGroup.add(flue);

      // Copper heating pipes below
      [-0.14, 0, 0.14].forEach((px) => {
        const pipe = new THREE.Mesh(
          track(new THREE.CylinderGeometry(0.025, 0.025, 0.55, 8)),
          copperMat,
        );
        pipe.position.set(px, -0.68, 0);
        eqGroup.add(pipe);
      });

      // Red F.28 fault LED panel
      boilerLedMat = track(
        new THREE.MeshStandardMaterial({
          color: 0xe5484d,
          emissive: 0xe5484d,
          emissiveIntensity: 1.6,
        }),
      );
      const display = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.14, 0.04)), boilerLedMat);
      display.position.set(0, -0.14, 0.18);
      eqGroup.add(display);
    } else if (eq.kind === 'radiator') {
      // Multi-fin wall radiator
      for (let i = -3; i <= 3; i++) {
        const fin = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.11, 0.62, 0.14)),
          track(new THREE.MeshStandardMaterial({ color: 0xf5f5f2, roughness: 0.32, metalness: 0.25 })),
        );
        fin.position.x = i * 0.14;
        fin.userData = { kind: 'equipment', unitId: unit.id, equipmentId: eq.id };
        interactables.push(fin);
        eqGroup.add(fin);
      }

      // If Loft 31, also add the 2nd portable heater delivered by CleanCrew at 12:18
      if (unit.id === 'unt-a80ad179fd0b') {
        portableHeaterGroup = new THREE.Group();
        portableHeaterGroup.position.set(-1.35, -0.35, -0.45);
        for (let f = -2; f <= 2; f++) {
          const pFin = new THREE.Mesh(
            track(new THREE.BoxGeometry(0.07, 0.58, 0.28)),
            track(
              new THREE.MeshStandardMaterial({
                color: 0xfef0d8,
                emissive: 0xe69a0e,
                emissiveIntensity: 0.35,
                roughness: 0.35,
              }),
            ),
          );
          pFin.position.x = f * 0.09;
          pFin.userData = { kind: 'equipment', unitId: unit.id, equipmentId: eq.id };
          interactables.push(pFin);
          portableHeaterGroup.add(pFin);
        }
        eqGroup.add(portableHeaterGroup);
      }
    } else if (eq.kind === 'smart_lock') {
      lockBadgeMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x18a058,
          emissive: 0x18a058,
          emissiveIntensity: 0.9,
          roughness: 0.25,
        }),
      );
      const lockPlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.32, 0.1)), metalDarkMat);
      lockPlate.userData = { kind: 'equipment', unitId: unit.id, equipmentId: eq.id };
      interactables.push(lockPlate);
      eqGroup.add(lockPlate);

      const lockLed = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.1, 0.03)), lockBadgeMat);
      lockLed.position.set(0, 0.06, 0.05);
      eqGroup.add(lockLed);
    } else if (eq.kind === 'shower') {
      const riser = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.03, 0.03, 1.25, 8)),
        copperMat,
      );
      riser.userData = { kind: 'equipment', unitId: unit.id, equipmentId: eq.id };
      interactables.push(riser);
      eqGroup.add(riser);

      const head = new THREE.Mesh(track(new THREE.CylinderGeometry(0.14, 0.12, 0.06, 12)), metalDarkMat);
      head.position.set(0, 0.65, 0.18);
      eqGroup.add(head);
    }

    unitGroup.add(eqGroup);

    const eqAnchor = new THREE.Object3D();
    eqAnchor.position.set(0, 0.5, 0);
    eqGroup.add(eqAnchor);
    anchors.push({
      id: eq.id,
      kind: 'equipment',
      buildingId: unit.buildingId,
      unitId: unit.id,
      equipmentId: eq.id,
      label: eq.label,
      object: eqAnchor,
    });

    return { portableHeaterGroup, boilerLedMat, lockBadgeMat };
  };

  // Build each building and its floors
  for (const bSpec of LINDENHOF_SPEC.buildings) {
    const bGroup = new THREE.Group();
    bGroup.name = `Building_${bSpec.shortLabel}`;
    bGroup.position.set(bSpec.worldCenter[0], bSpec.worldCenter[1], bSpec.worldCenter[2]);
    root.add(bGroup);

    addContactShadow(
      bGroup,
      0,
      0,
      bSpec.footprint.width + 2.4,
      bSpec.footprint.depth + 2.4,
      0.035,
    );

    const floorGroups: THREE.Group[] = [];
    for (let fl = 0; fl < bSpec.footprint.floors; fl++) {
      const flGroup = new THREE.Group();
      flGroup.name = `${bSpec.shortLabel}_Floor_${fl}`;
      flGroup.position.y = fl * bSpec.footprint.floorHeight;
      bGroup.add(flGroup);
      floorGroups.push(flGroup);

      // Floor structural slab
      const slab = new THREE.Mesh(
        track(
          new THREE.BoxGeometry(
            bSpec.footprint.width,
            0.18,
            bSpec.footprint.depth,
          ),
        ),
        unlabelledWallMat,
      );
      slab.position.y = 0.09;
      slab.receiveShadow = enableShadows;
      slab.castShadow = enableShadows;
      flGroup.add(slab);
    }

    // Ground-floor building entry door + smart lock
    const frontDoorZ = bSpec.role === 'front' ? bSpec.footprint.depth / 2 + 0.04 : bSpec.footprint.depth / 2 + 0.04;
    const doorMesh = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 2.35, 0.14)), metalDarkMat);
    doorMesh.position.set(0, 1.25, frontDoorZ);
    doorMesh.userData = { kind: 'building_door', buildingId: bSpec.id };
    interactables.push(doorMesh);
    floorGroups[0].add(doorMesh);

    const doorAnchor = new THREE.Object3D();
    doorAnchor.position.set(0, 1.7, frontDoorZ + 0.2);
    floorGroups[0].add(doorAnchor);
    anchors.push({
      id: bSpec.doorLock.id,
      kind: 'building_door',
      buildingId: bSpec.id,
      equipmentId: bSpec.doorLock.id,
      label: bSpec.doorLock.name,
      object: doorAnchor,
    });

    // Building-level overview anchor above roof ridge so it never overlaps top-floor units
    const bAnchor = new THREE.Object3D();
    bAnchor.position.set(0, bSpec.footprint.floors * bSpec.footprint.floorHeight + 3.3, 0);
    bGroup.add(bAnchor);
    anchors.push({
      id: bSpec.id,
      kind: 'building',
      buildingId: bSpec.id,
      label: bSpec.name,
      object: bAnchor,
    });

    // Pitched Altbau maquette roof
    const roofGroup = new THREE.Group();
    roofGroup.position.y = bSpec.footprint.floors * bSpec.footprint.floorHeight;
    const eaves = new THREE.Mesh(
      track(
        new THREE.BoxGeometry(
          bSpec.footprint.width + 0.5,
          0.26,
          bSpec.footprint.depth + 0.5,
        ),
      ),
      wallMat,
    );
    eaves.position.y = 0.13;
    eaves.castShadow = enableShadows;
    roofGroup.add(eaves);

    // Gabled pitched roof prism built with extruded Triangle shape
    const halfD = (bSpec.footprint.depth + 0.3) / 2;
    const ridgeH = 2.15;
    const roofShape = new THREE.Shape();
    roofShape.moveTo(-halfD, 0);
    roofShape.lineTo(halfD, 0);
    roofShape.lineTo(0, ridgeH);
    roofShape.closePath();
    const extrudeGeo = track(
      new THREE.ExtrudeGeometry(roofShape, {
        depth: bSpec.footprint.width + 0.25,
        bevelEnabled: false,
      }),
    );
    extrudeGeo.rotateY(Math.PI / 2);
    extrudeGeo.translate(-(bSpec.footprint.width + 0.25) / 2, 0.26, 0);
    const roofMesh = new THREE.Mesh(extrudeGeo, roofMat);
    roofMesh.castShadow = enableShadows;
    roofMesh.receiveShadow = enableShadows;
    roofMesh.userData = { kind: 'building', buildingId: bSpec.id };
    interactables.push(roofMesh);
    roofGroup.add(roofMesh);
    bGroup.add(roofGroup);

    // Dashed amber perimeter outline for Vorderhaus Building Case
    let outlineGroup: THREE.Group | undefined;
    let outlineMat: THREE.LineDashedMaterial | undefined;
    if (bSpec.role === 'front') {
      outlineGroup = new THREE.Group();
      const boxGeo = track(
        new THREE.BoxGeometry(
          bSpec.footprint.width + 1.15,
          bSpec.footprint.floors * bSpec.footprint.floorHeight + 2.3,
          bSpec.footprint.depth + 1.15,
        ),
      );
      const edges = track(new THREE.EdgesGeometry(boxGeo));
      outlineMat = track(
        new THREE.LineDashedMaterial({
          color: 0xe69a0e,
          dashSize: 0.65,
          gapSize: 0.38,
          transparent: true,
          opacity: 0.92,
        }),
      );
      const line = new THREE.LineSegments(edges, outlineMat);
      line.computeLineDistances();
      line.position.y = (bSpec.footprint.floors * bSpec.footprint.floorHeight + 2.3) / 2;
      outlineGroup.add(line);
      bGroup.add(outlineGroup);
    }

    buildingRefs[bSpec.id] = {
      spec: bSpec,
      group: bGroup,
      floorGroups,
      roofGroup,
      anchorObj: bAnchor,
      outlineGroup,
      outlineMat,
    };
  }

  // Build unlabelled plain volumes (nothing invented)
  for (const vol of LINDENHOF_SPEC.unlabelledVolumes) {
    const bRef = buildingRefs[vol.buildingId];
    const flGroup = bRef.floorGroups[vol.floor];
    const box = new THREE.Mesh(
      track(
        new THREE.BoxGeometry(
          vol.localBounds.width,
          vol.localBounds.height - 0.12,
          vol.localBounds.depth,
        ),
      ),
      unlabelledWallMat,
    );
    box.position.set(
      vol.localBounds.x,
      vol.localBounds.height / 2 + 0.14,
      vol.localBounds.z,
    );
    box.castShadow = enableShadows;
    box.receiveShadow = enableShadows;
    box.userData = { kind: 'building', buildingId: vol.buildingId };
    interactables.push(box);
    flGroup.add(box);

    // Subtle recessed dark architectural windows on front/back faces
    const winMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x3b4048,
        roughness: 0.35,
        metalness: 0.4,
      }),
    );
    for (const wx of [-1.7, 0, 1.7]) {
      for (const wzSign of [-1, 1]) {
        const wPane = new THREE.Mesh(track(new THREE.BoxGeometry(0.95, 1.35, 0.08)), winMat);
        wPane.position.set(
          vol.localBounds.x + wx,
          vol.localBounds.height * 0.56 + 0.12,
          vol.localBounds.z + wzSign * (vol.localBounds.depth / 2 + 0.01),
        );
        flGroup.add(wPane);
      }
    }
  }

  // Build active labelled apartments (Studio 11, Balcony 21, Loft 31) with full interiors & glowing windows
  for (const uSpec of LINDENHOF_SPEC.units) {
    const bRef = buildingRefs[uSpec.buildingId];
    const flGroup = bRef.floorGroups[uSpec.floor];
    const uGroup = new THREE.Group();
    uGroup.name = `Unit_${uSpec.shortName}`;
    uGroup.position.set(uSpec.localBounds.x, 0.16, uSpec.localBounds.z);
    flGroup.add(uGroup);

    const w = uSpec.localBounds.width;
    const d = uSpec.localBounds.depth;
    const h = uSpec.localBounds.height;

    const interiorGlowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xf7f2e8,
        emissive: 0xe69a0e,
        emissiveIntensity: 0.45,
        roughness: 0.85,
      }),
    );

    const windowGlowMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xfff3d9,
        emissive: 0xe69a0e,
        emissiveIntensity: 1.15,
        roughness: 0.2,
        metalness: 0.2,
      }),
    );

    // Interior room floor plates
    for (const room of uSpec.rooms) {
      if (room.kind === 'balcony') {
        const balSlab = new THREE.Mesh(
          track(new THREE.BoxGeometry(room.width, 0.14, room.depth)),
          wallMat,
        );
        balSlab.position.set(room.x, 0.02, room.z);
        balSlab.castShadow = enableShadows;
        uGroup.add(balSlab);

        const rail = new THREE.Mesh(
          track(new THREE.BoxGeometry(room.width, 0.92, 0.08)),
          metalDarkMat,
        );
        rail.position.set(room.x, 0.52, room.z + room.depth / 2 - 0.05);
        uGroup.add(rail);
      } else {
        const rMat = room.kind === 'bathroom' ? tileFloorMat : floorParquetMat;
        const rFloor = new THREE.Mesh(
          track(new THREE.BoxGeometry(room.width, 0.07, room.depth)),
          rMat,
        );
        rFloor.position.set(room.x, 0.04, room.z);
        rFloor.receiveShadow = enableShadows;
        rFloor.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
        interactables.push(rFloor);
        uGroup.add(rFloor);
      }
    }

    // Interior low partition walls (always visible in cutaway)
    const wallT = 0.12;
    const innerH = h - 0.25;
    const backWall = new THREE.Mesh(track(new THREE.BoxGeometry(w, innerH, wallT)), interiorGlowMat);
    backWall.position.set(0, innerH / 2, -d / 2 + wallT / 2);
    backWall.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
    interactables.push(backWall);
    uGroup.add(backWall);

    // Interior room furniture blocks
    for (const fItem of uSpec.furniture) {
      const fMesh = buildFurnitureMesh(fItem);
      uGroup.add(fMesh);
    }

    // Exterior facade walls & glowing windows (hidden/cutaway when drilling into Apartment level!)
    const exteriorShell = new THREE.Group();
    const frontWall = new THREE.Mesh(track(new THREE.BoxGeometry(w, innerH, wallT)), wallMat);
    frontWall.position.set(0, innerH / 2, d / 2 - wallT / 2);
    frontWall.castShadow = enableShadows;
    frontWall.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
    interactables.push(frontWall);
    exteriorShell.add(frontWall);

    const leftWall = new THREE.Mesh(track(new THREE.BoxGeometry(wallT, innerH, d)), wallMat);
    leftWall.position.set(-w / 2 + wallT / 2, innerH / 2, 0);
    leftWall.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
    interactables.push(leftWall);
    exteriorShell.add(leftWall);

    const rightWall = new THREE.Mesh(track(new THREE.BoxGeometry(wallT, innerH, d)), wallMat);
    rightWall.position.set(w / 2 - wallT / 2, innerH / 2, 0);
    rightWall.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
    interactables.push(rightWall);
    exteriorShell.add(rightWall);

    // Glowing architectural windows on front, rear, and exposed gable walls
    const winCount = w > 10 ? 5 : 3;
    for (let wi = 0; wi < winCount; wi++) {
      const wx = ((wi + 0.5) / winCount - 0.5) * (w - 1.4);
      for (const zSign of [-1, 1]) {
        const wGlass = new THREE.Mesh(
          track(new THREE.BoxGeometry(1.15, 1.42, 0.1)),
          windowGlowMat,
        );
        wGlass.position.set(wx, innerH * 0.55, zSign * (d / 2 + 0.01));
        wGlass.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
        interactables.push(wGlass);
        exteriorShell.add(wGlass);
      }
    }
    const sideSignList =
      uSpec.doorSide === 'full'
        ? [-1, 1]
        : uSpec.doorSide === 'left'
          ? [-1]
          : [1];
    for (const xSign of sideSignList) {
      for (const wz of [-1.8, 1.8]) {
        const sGlass = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.1, 1.42, 1.15)),
          windowGlowMat,
        );
        sGlass.position.set(xSign * (w / 2 + 0.01), innerH * 0.55, wz);
        sGlass.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
        interactables.push(sGlass);
        exteriorShell.add(sGlass);
      }
    }

    // Unit ceiling cap (lifts off in Apartment cutaway mode)
    const ceilingCap = new THREE.Mesh(
      track(new THREE.BoxGeometry(w, 0.14, d)),
      interiorGlowMat,
    );
    ceilingCap.position.set(0, innerH + 0.04, 0);
    ceilingCap.userData = { kind: 'unit', unitId: uSpec.id, buildingId: uSpec.buildingId };
    interactables.push(ceilingCap);
    exteriorShell.add(ceilingCap);

    uGroup.add(exteriorShell);

    // Subtle interior point light so each flat genuinely glows from inside onto the maquette
    const unitLight = new THREE.PointLight(0xe69a0e, 1.4, 9.5, 1.7);
    unitLight.position.set(0, 1.7, 0);
    uGroup.add(unitLight);

    // Red-only architectural rectangular perimeter halo on unit floor edge (no circular protrusion)
    const haloMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xe5484d,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    const haloShape = new THREE.Shape();
    const hw = w / 2 + 0.28;
    const hd = d / 2 + 0.28;
    haloShape.moveTo(-hw, -hd);
    haloShape.lineTo(hw, -hd);
    haloShape.lineTo(hw, hd);
    haloShape.lineTo(-hw, hd);
    haloShape.closePath();
    const holePath = new THREE.Path();
    const ihw = w / 2 + 0.04;
    const ihd = d / 2 + 0.04;
    holePath.moveTo(-ihw, -ihd);
    holePath.lineTo(-ihw, ihd);
    holePath.lineTo(ihw, ihd);
    holePath.lineTo(ihw, -ihd);
    holePath.closePath();
    haloShape.holes.push(holePath);
    const haloMesh = new THREE.Mesh(track(new THREE.ShapeGeometry(haloShape)), haloMat);
    haloMesh.rotation.x = -Math.PI / 2;
    haloMesh.position.y = 0.05;
    uGroup.add(haloMesh);

    // Equipment assemblies inside unit
    let portableHeaterGroup: THREE.Group | undefined;
    let boilerLedMat: THREE.MeshStandardMaterial | undefined;
    let lockBadgeMat: THREE.MeshStandardMaterial | undefined;
    for (const eq of uSpec.equipment) {
      const res = buildEquipmentAssembly(uSpec, eq, uGroup);
      if (res.portableHeaterGroup) portableHeaterGroup = res.portableHeaterGroup;
      if (res.boilerLedMat) boilerLedMat = res.boilerLedMat;
      if (res.lockBadgeMat) lockBadgeMat = res.lockBadgeMat;
    }

    const uAnchor = new THREE.Object3D();
    uAnchor.position.set(0, h * 0.9, 0);
    uGroup.add(uAnchor);
    anchors.push({
      id: uSpec.id,
      kind: 'unit',
      buildingId: uSpec.buildingId,
      unitId: uSpec.id,
      label: uSpec.shortName,
      object: uAnchor,
    });

    unitRefs[uSpec.id] = {
      spec: uSpec,
      group: uGroup,
      exteriorShell,
      ceilingCap,
      interiorGlowMat,
      windowGlowMat,
      haloMesh,
      haloMat,
      unitLight,
      portableHeaterGroup,
      boilerLedMat,
      lockBadgeMat:
        lockBadgeMat ??
        track(new THREE.MeshStandardMaterial({ color: 0x18a058 })),
    };
  }

  // -------------------------------------------------------
  // 3. STATE & CAMERA POSE UPDATERS
  // -------------------------------------------------------
  const updateFromSnapshot: TwinSceneHandle['updateFromSnapshot'] = (
    snapshot,
    nav,
    elapsedSec,
    reducedMotion,
  ) => {
    const isBuildingLevel = nav.level === 'building';
    const isAptOrEq = nav.level === 'apartment' || nav.level === 'equipment';
    const activeUnit = nav.unitId ? unitRefs[nav.unitId] : null;

    // 1. Building floor explosion & roof cutaway
    for (const bSpec of LINDENHOF_SPEC.buildings) {
      const bRef = buildingRefs[bSpec.id];
      const isSelectedBuilding = nav.buildingId === bSpec.id;
      const explode = isBuildingLevel && isSelectedBuilding
        ? Math.max(0.45, nav.explodedFactor)
        : nav.explodedFactor;
      const explodeStep = isBuildingLevel ? 2.0 : 1.45;

      bRef.floorGroups.forEach((flGroup, flIdx) => {
        const targetY =
          flIdx * bSpec.footprint.floorHeight + flIdx * explode * explodeStep;
        flGroup.position.y += (targetY - flGroup.position.y) * 0.18;

        // Hide floors strictly above the selected unit during Apartment / Equipment inspection
        if (isAptOrEq && activeUnit && activeUnit.spec.buildingId === bSpec.id) {
          flGroup.visible = flIdx <= activeUnit.spec.floor;
        } else if (
          isBuildingLevel &&
          isSelectedBuilding &&
          nav.focusedFloor !== null
        ) {
          flGroup.visible = flIdx <= nav.focusedFloor;
        } else {
          flGroup.visible = true;
        }
      });

      // Roof lifts or hides on exploded building or apartment interior inspection
      const hideRoof =
        (isAptOrEq && activeUnit?.spec.buildingId === bSpec.id) ||
        (isBuildingLevel && isSelectedBuilding && explode > 0.25);
      bRef.roofGroup.visible = !hideRoof;
      const topFloorY =
        (bSpec.footprint.floors - 1) *
          (bSpec.footprint.floorHeight + explode * explodeStep) +
        bSpec.footprint.floorHeight;
      bRef.roofGroup.position.y += (topFloorY - bRef.roofGroup.position.y) * 0.18;

      const anchorTargetY = topFloorY + (hideRoof ? 1.4 : 2.9);
      bRef.anchorObj.position.y += (anchorTargetY - bRef.anchorObj.position.y) * 0.18;

      // Vorderhaus dashed amber Building Case outline
      if (bRef.outlineGroup && bRef.outlineMat) {
        bRef.outlineGroup.visible =
          snapshot.frontBuildingCaseActive && !isAptOrEq;
        const pulse = reducedMotion ? 0.85 : 0.68 + 0.25 * Math.sin(elapsedSec * 2.2);
        bRef.outlineMat.opacity = pulse;
      }
    }

    // 2. Unit semantic glow, cutaway shell, portable heater, smart lock LED
    for (const uId of Object.keys(unitRefs)) {
      const uRef = unitRefs[uId];
      const uCase = snapshot.units[uId];
      const stateHex = uCase ? STATE_COLOR_HEX[uCase.visualState] : STATE_COLOR_HEX.neutral;
      _scratchColor.setHex(stateHex);

      uRef.windowGlowMat.emissive.copy(_scratchColor);
      uRef.windowGlowMat.emissiveIntensity =
        uCase?.visualState === 'red' ? 1.55 : 1.05;
      uRef.interiorGlowMat.emissive.copy(_scratchColor);
      uRef.interiorGlowMat.emissiveIntensity =
        isAptOrEq && nav.unitId === uId ? 0.28 : 0.52;
      uRef.unitLight.color.copy(_scratchColor);
      uRef.unitLight.intensity = uCase?.visualState === 'red' ? 1.85 : 1.15;

      // Exterior wall/ceiling cutaway when viewing Apartment or Equipment
      const cutaway = isAptOrEq && nav.unitId === uId;
      uRef.exteriorShell.visible = !cutaway;

      // Red pulse halo strictly on red needs-human units
      if (uCase?.visualState === 'red' && !cutaway) {
        const wave = reducedMotion ? 0.45 : 0.28 + 0.34 * (0.5 + 0.5 * Math.sin(elapsedSec * 3.1));
        uRef.haloMat.opacity = wave;
        const s = reducedMotion ? 1.0 : 0.98 + 0.08 * Math.sin(elapsedSec * 3.1);
        uRef.haloMesh.scale.set(s, s, 1);
      } else {
        uRef.haloMat.opacity = 0;
      }

      // Loft 31 2nd portable heater delivered at 12:18
      if (uRef.portableHeaterGroup && uCase) {
        uRef.portableHeaterGroup.visible = uCase.secondHeaterDelivered;
      }

      // Lock badge color (9% critical amber/red -> 100% replaced green)
      if (uCase) {
        const lockHex =
          uCase.lockStatus === 'replaced'
            ? 0x18a058
            : uCase.lockStatus === 'critical'
              ? 0xe5484d
              : uCase.lockStatus === 'low'
                ? 0xe69a0e
                : 0x18a058;
        uRef.lockBadgeMat.color.setHex(lockHex);
        uRef.lockBadgeMat.emissive.setHex(lockHex);
      }
    }
  };

  const updateLighting: TwinSceneHandle['updateLighting'] = (sky) => {
    scene.background = new THREE.Color(sky.backgroundColor);
    if (!scene.fog || !(scene.fog instanceof THREE.FogExp2)) {
      scene.fog = new THREE.FogExp2(sky.fogColor, sky.fogDensity);
    } else {
      scene.fog.color.set(sky.fogColor);
      scene.fog.density = sky.fogDensity;
    }

    sunLight.position.set(sky.sunPosition[0], sky.sunPosition[1], sky.sunPosition[2]);
    sunLight.color.set(sky.sunColor);
    sunLight.intensity = sky.sunIntensity;

    hemiLight.color.set(sky.hemiSkyColor);
    hemiLight.groundColor.set(sky.hemiGroundColor);
    hemiLight.intensity = sky.hemiIntensity;

    courtyardLights.forEach((pt) => {
      pt.intensity = sky.lampIntensity;
    });
  };

  const getCameraPoseForNav: TwinSceneHandle['getCameraPoseForNav'] = (nav) => {
    if (nav.level === 'equipment' && nav.unitId && nav.equipmentId) {
      const uRef = unitRefs[nav.unitId];
      const eq = uRef?.spec.equipment.find((e) => e.id === nav.equipmentId);
      if (uRef && eq) {
        uRef.group.getWorldPosition(_scratchWorldPos);
        const eqWorld = _scratchWorldPos
          .clone()
          .add(new THREE.Vector3(eq.localPos[0], eq.localPos[1], eq.localPos[2]));
        return {
          target: eqWorld,
          position: eqWorld.clone().add(new THREE.Vector3(2.8, 3.0, 4.1)),
        };
      }
    }

    if (nav.level === 'apartment' && nav.unitId) {
      const uRef = unitRefs[nav.unitId];
      if (uRef) {
        uRef.group.getWorldPosition(_scratchWorldPos);
        const center = _scratchWorldPos.clone().add(new THREE.Vector3(0, 1.2, 0));
        return {
          target: center,
          position: center.clone().add(new THREE.Vector3(5.6, 8.8, 8.2)),
        };
      }
    }

    const exp = Math.max(0, Math.min(1, nav.explodedFactor ?? 0));

    if (nav.level === 'building' && nav.buildingId) {
      const bRef = buildingRefs[nav.buildingId];
      if (bRef) {
        const c = new THREE.Vector3(...bRef.spec.worldCenter).add(
          new THREE.Vector3(0, 6.4 + exp * 2.2, 0),
        );
        return {
          target: c,
          position: c.clone().add(new THREE.Vector3(14.5 + exp * 4.0, 11.0 + exp * 3.0, 16.5 + exp * 4.5)),
        };
      }
    }

    // Level 1: Property overview framing Vorderhaus, Courtyard + Gate, and Hinterhaus (adapts to Explode slider)
    return {
      target: new THREE.Vector3(-0.7, 4.8 + exp * 2.2, -0.8),
      position: new THREE.Vector3(24.5 + exp * 5.2, 22.0 + exp * 4.8, 33.0 + exp * 6.5),
    };
  };

  const dispose = () => {
    disposables.forEach((d) => d.dispose());
  };

  return {
    scene,
    root,
    textures,
    interactables,
    anchors,
    sunLight,
    fillLight,
    hemiLight,
    courtyardLights,
    updateFromSnapshot,
    updateLighting,
    getCameraPoseForNav,
    dispose,
  };
}
