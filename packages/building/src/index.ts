import { buildingInputSchema, type BuildingInput } from "./input";

export { buildingInputSchema, type BuildingInput } from "./input";

export const STOREY_PITCH = 2.75;

const ROOM_HEIGHT = 2.5;
const SLAB_THICKNESS = STOREY_PITCH - ROOM_HEIGHT;
const EXTERIOR_THICKNESS = 0.2;
const UNIT_WIDTH = 7.9;
const UNIT_DEPTH = 6.4;
const CUT_HEIGHT = 0.3;

export type Vector3 = readonly [x: number, y: number, z: number];
export type Bounds = { min: Vector3; max: Vector3 };

type CameraPreset = {
  position: Vector3;
  target: Vector3;
  frameWidth: number;
  frameHeight: number;
};

type UnitNode = {
  nodeId: string;
  unitId: string;
  templateId: string;
  floor: number;
  position: number;
  transform: { position: Vector3; rotationY: number };
  bounds: Bounds;
  camera: CameraPreset;
};

type FloorSlab = { nodeId: string; floor: number; bounds: Bounds };
type WallSide = "north" | "south" | "east" | "west";
type ExteriorWall = FloorSlab & { side: WallSide; cut: boolean };
type Segment = { nodeId: string; floor: number; start: Vector3; end: Vector3 };
type AssetInput = BuildingInput["sharedAssets"][number];
type AssetPath = {
  assetId: string;
  kind: AssetInput["kind"];
  unitIds: string[];
  segments: Segment[];
  branches: (Segment & { unitId: string })[];
};

export type BuildingScene = {
  buildingId: string;
  bounds: Bounds;
  units: UnitNode[];
  slabs: FloorSlab[];
  cutaway: { walls: ExteriorWall[] };
  sharedAssets: AssetPath[];
  overviewCamera: CameraPreset;
};

const assetPorts = {
  riser: [5.6, -5.92],
  uplink: [5.95, -5.92],
  boiler: [2.71, -5.83],
} satisfies Record<AssetInput["kind"], readonly [x: number, z: number]>;

const wallSides: readonly WallSide[] = ["north", "east", "south", "west"];

function cameraFor({ min, max }: Bounds): CameraPreset {
  const width = max[0] - min[0];
  const height = max[1] - min[1];
  const depth = max[2] - min[2];
  const target: Vector3 = [min[0] + width / 2, min[1] + height / 2, min[2] + depth / 2];
  const axisOffset = Math.hypot(width, height, depth) / Math.sqrt(3);
  const padding = 1.1;
  return {
    position: [target[0] - axisOffset, target[1] + axisOffset, target[2] + axisOffset],
    target,
    frameWidth: ((width + depth) / Math.SQRT2) * padding,
    frameHeight: ((width + depth) / Math.sqrt(6) + height * Math.sqrt(2 / 3)) * padding,
  };
}

function unitNode(unit: BuildingInput["units"][number]): UnitNode {
  const { id, floor, position, templateId } = unit;
  const x = position * UNIT_WIDTH;
  const y = floor * STOREY_PITCH;
  const bounds: Bounds = {
    min: [x - EXTERIOR_THICKNESS, y - SLAB_THICKNESS, EXTERIOR_THICKNESS - UNIT_DEPTH],
    max: [(position + 1) * UNIT_WIDTH - EXTERIOR_THICKNESS, y + ROOM_HEIGHT, EXTERIOR_THICKNESS],
  };
  return {
    nodeId: `unit:${id}`,
    unitId: id,
    templateId,
    floor,
    position,
    transform: { position: [x, y, 0], rotationY: 0 },
    bounds,
    camera: cameraFor(bounds),
  };
}

function exteriorWalls({ floor, bounds }: FloorSlab): ExteriorWall[] {
  const { min, max } = bounds;
  const [west, , north] = min;
  const [east, y, south] = max;
  return wallSides.map((side) => {
    const cut = side === "south" || side === "west";
    const top = y + (cut ? CUT_HEIGHT : ROOM_HEIGHT);
    // North/south span the corners. East/west fit between them.
    const extents = {
      north: { min: [west, y, north], max: [east, top, north + EXTERIOR_THICKNESS] },
      east: {
        min: [east - EXTERIOR_THICKNESS, y, north + EXTERIOR_THICKNESS],
        max: [east, top, south - EXTERIOR_THICKNESS],
      },
      south: { min: [west, y, south - EXTERIOR_THICKNESS], max: [east, top, south] },
      west: {
        min: [west, y, north + EXTERIOR_THICKNESS],
        max: [west + EXTERIOR_THICKNESS, top, south - EXTERIOR_THICKNESS],
      },
    } satisfies Record<WallSide, Bounds>;
    return { nodeId: `wall:${floor}:${side}`, floor, side, cut, bounds: extents[side] };
  });
}

function assetPath({ id, kind, units: members }: AssetInput, units: UnitNode[]): AssetPath {
  const memberIds = new Set(members);
  const served = units.filter((unit) => memberIds.has(unit.unitId));
  const [portX, portZ] = assetPorts[kind];
  const trunkPosition = Math.min(...served.map((unit) => unit.position));
  const trunkX = trunkPosition * UNIT_WIDTH + portX;
  const topFloor = Math.max(...served.map((unit) => unit.floor));
  const segments = Array.from({ length: topFloor + 1 }, (_, floor): Segment => {
    const y = floor * STOREY_PITCH;
    return {
      nodeId: `asset-segment:${id}:${floor}`,
      floor,
      start: [trunkX, y - SLAB_THICKNESS, portZ],
      end: [trunkX, y + ROOM_HEIGHT, portZ],
    };
  });
  const branches: AssetPath["branches"] = [];
  const branchEndByFloor = new Map<number, number>();
  for (const { unitId, floor, position } of served) {
    if (position === trunkPosition) continue;

    const y = floor * STOREY_PITCH;
    const endX = position * UNIT_WIDTH + portX;
    branches.push({
      nodeId: `asset-branch:${id}:${floor}:${position}`,
      unitId,
      floor,
      start: [branchEndByFloor.get(floor) ?? trunkX, y, portZ],
      end: [endX, y, portZ],
    });
    branchEndByFloor.set(floor, endX);
  }
  return { assetId: id, kind, unitIds: served.map((unit) => unit.unitId), segments, branches };
}

export function buildBuildingScene(input: BuildingInput): BuildingScene {
  const {
    building,
    units: inputUnits,
    sharedAssets: inputAssets,
  } = buildingInputSchema.parse(input);
  const units = inputUnits
    .toSorted((a, b) => a.floor - b.floor || a.position - b.position)
    .map(unitNode);
  const positions =
    building.unitsPerFloor ?? Math.max(1, ...units.map((unit) => unit.position + 1));
  const min: Vector3 = [-EXTERIOR_THICKNESS, -SLAB_THICKNESS, EXTERIOR_THICKNESS - UNIT_DEPTH];
  const max: Vector3 = [
    positions * UNIT_WIDTH - EXTERIOR_THICKNESS,
    (building.floors - 1) * STOREY_PITCH + ROOM_HEIGHT,
    EXTERIOR_THICKNESS,
  ];
  const bounds = { min, max };
  const slabs = Array.from({ length: building.floors }, (_, floor): FloorSlab => {
    const y = floor * STOREY_PITCH;
    return {
      nodeId: `slab:${floor}`,
      floor,
      bounds: { min: [min[0], y - SLAB_THICKNESS, min[2]], max: [max[0], y, max[2]] },
    };
  });
  const sharedAssets = inputAssets
    .toSorted((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((asset) => assetPath(asset, units));

  return {
    buildingId: building.id,
    bounds,
    units,
    slabs,
    cutaway: { walls: slabs.flatMap(exteriorWalls) },
    sharedAssets,
    overviewCamera: cameraFor(bounds),
  };
}

type HighlightSelection = { unitIds: readonly string[]; sharedAssetIds: readonly string[] };

export function highlight(scene: BuildingScene, selection: HighlightSelection): string[] {
  const unitIds = new Set(selection.unitIds);
  const assetIds = new Set(selection.sharedAssetIds);
  return [
    ...scene.units.filter((unit) => unitIds.has(unit.unitId)).map((unit) => unit.nodeId),
    ...scene.sharedAssets
      .filter((asset) => assetIds.has(asset.assetId))
      .flatMap(({ segments, branches }) => [...segments, ...branches].map((node) => node.nodeId)),
  ];
}
