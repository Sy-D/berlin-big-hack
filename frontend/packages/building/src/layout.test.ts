import { expect, test } from "bun:test";
import {
  buildBuildingScene,
  buildingInputSchema,
  highlight,
  type AssetPath,
  type BuildingInput,
  type CameraPreset,
  type ExteriorWall,
  type FloorSlab,
  type HighlightSelection,
  type Segment,
  type UnitNode,
  type WallSide,
} from "./index";

const apartment = "apartment";
const demo: BuildingInput = {
  building: { id: "demo-building", floors: 3, unitsPerFloor: 3 },
  units: Array.from({ length: 9 }, (_, index) => ({
    id: String(index + 1),
    floor: Math.floor(index / 3),
    position: index % 3,
    templateId: apartment,
    sharedAssetIds: index % 3 === 0 ? ["hot-water"] : [],
  })),
  sharedAssets: [{ id: "hot-water", kind: "riser", units: ["1", "4", "7"] }],
};

test("stacks apartment shells and slabs on the GLB storey pitch and retains empty slots", () => {
  const scene = buildBuildingScene({
    building: { id: "tall", floors: 8 },
    units: [
      { id: "lower", floor: 0, position: 5, templateId: apartment, sharedAssetIds: [] },
      { id: "upper", floor: 7, position: 5, templateId: apartment, sharedAssetIds: [] },
    ],
    sharedAssets: [],
  });
  const [lower, upper]: UnitNode[] = scene.units;
  const topSlab: FloorSlab | undefined = scene.slabs[7];

  expect(scene.units).toHaveLength(2);
  expect(scene.slabs).toHaveLength(8);
  expect(lower?.transform.position).toEqual([39.5, 0, 0]);
  expect(upper?.transform.position).toEqual([39.5, 19.25, 0]);
  expect(scene.bounds.min).toEqual([-0.2, -0.25, -6.2]);
  expect(scene.bounds.max[0]).toBeCloseTo(47.2);
  expect(scene.bounds.max[1]).toBe(21.75);
  expect(topSlab?.bounds.min[1]).toBe(19);
  expect(topSlab?.bounds.max[1]).toBe(19.23);
  expect(upper?.camera.target).toEqual([43.25, 20.375, -3]);
  expect(scene.overviewCamera.frameWidth).toBeGreaterThan(upper?.camera.frameWidth ?? 0);

  const camera: CameraPreset = scene.overviewCamera;
  for (const x of [scene.bounds.min[0], scene.bounds.max[0]]) {
    for (const y of [scene.bounds.min[1], scene.bounds.max[1]]) {
      for (const z of [scene.bounds.min[2], scene.bounds.max[2]]) {
        const dx = x - camera.target[0];
        const dy = y - camera.target[1];
        const dz = z - camera.target[2];
        const projectedX = (dx + dz) / Math.SQRT2;
        const projectedY = (dx + 2 * dy - dz) / Math.sqrt(6);
        expect(Math.abs(projectedX)).toBeLessThanOrEqual(camera.frameWidth / 2);
        expect(Math.abs(projectedY)).toBeLessThanOrEqual(camera.frameHeight / 2);
      }
    }
  }
});

test("cuts the south, west and party walls and separates every column on each floor", () => {
  const { cutaway } = buildBuildingScene(demo);
  const heights = {
    north: 2.5,
    east: 2.5,
    south: 0.3,
    west: 0.3,
    party: 0.3,
  } satisfies Record<WallSide, number>;
  const partyWalls: ExteriorWall[] = cutaway.walls.filter((wall) => wall.side === "party");
  expect(cutaway.walls).toHaveLength(18);
  expect(partyWalls.map(({ nodeId }) => nodeId)).toEqual([
    "wall:0:party:1",
    "wall:0:party:2",
    "wall:1:party:1",
    "wall:1:party:2",
    "wall:2:party:1",
    "wall:2:party:2",
  ]);
  for (const [index, { bounds }] of partyWalls.entries()) {
    expect(bounds.min[0]).toBeCloseTo(index % 2 === 0 ? 7.5 : 15.4);
    expect(bounds.max[0]).toBeCloseTo(index % 2 === 0 ? 7.9 : 15.8);
    expect(bounds.min[2]).toBe(-6);
    expect(bounds.max[2]).toBe(0);
  }
  for (const { side, cut, floor, bounds } of cutaway.walls) {
    expect(cut).toBe(heights[side] === 0.3);
    expect(bounds.min[1]).toBe(floor * 2.75);
    expect(bounds.max[1] - bounds.min[1]).toBeCloseTo(heights[side]);
  }
});

test("runs the hot-water riser vertically through demo units 4 and 7", () => {
  const scene = buildBuildingScene(demo);
  const riser: AssetPath | undefined = scene.sharedAssets[0];

  expect(riser?.unitIds).toEqual(["1", "4", "7"]);
  expect(riser?.segments.map(({ start, end }) => [start[1], end[1]])).toEqual([
    [-0.25, 2.5],
    [2.5, 5.25],
    [5.25, 8],
  ]);
  expect(riser?.segments.map(({ start, end }) => [start[0], start[2], end[0], end[2]])).toEqual(
    Array.from({ length: 3 }, () => [5.6, -5.92, 5.6, -5.92]),
  );
  expect(riser?.branches).toEqual([]);
  for (const id of ["4", "7"]) {
    const unit = scene.units.find(({ unitId }) => unitId === id);
    const segment: Segment | undefined = riser?.segments.find(({ floor }) => floor === unit?.floor);
    if (!unit || !segment) throw new Error(`Missing riser segment for unit ${id}`);

    expect(segment.center).toEqual([5.6, unit.transform.position[1] + 1.125, -5.92]);
    expect(segment.center[0]).toBeGreaterThan(unit.bounds.min[0]);
    expect(segment.center[0]).toBeLessThan(unit.bounds.max[0]);
    expect(segment.center[2]).toBeGreaterThan(unit.bounds.min[2]);
    expect(segment.center[2]).toBeLessThan(unit.bounds.max[2]);
    expect(segment.start[1]).toBe(unit.bounds.min[1]);
    expect(segment.end[1]).toBe(unit.bounds.max[1]);
  }
});

test("routes the uplink from the documented utility chase and lights the ticket selection", async () => {
  const input: BuildingInput = {
    building: { id: "wide", floors: 3, unitsPerFloor: 3 },
    units: [
      { id: "a", floor: 0, position: 0, templateId: apartment, sharedAssetIds: ["internet"] },
      { id: "b", floor: 1, position: 2, templateId: apartment, sharedAssetIds: ["internet"] },
      { id: "c", floor: 1, position: 1, templateId: apartment, sharedAssetIds: ["internet"] },
    ],
    sharedAssets: [{ id: "internet", kind: "uplink", units: ["a", "b", "c"] }],
  };
  const scene = buildBuildingScene(input);
  const asset = scene.sharedAssets[0];
  const readme = await Bun.file(new URL("../README.md", import.meta.url)).text();

  expect(asset?.segments).toHaveLength(2);
  expect(readme).toContain(`bathroom utility chase at local x = ${asset?.segments[0]?.start[0]} m`);
  expect(asset?.branches.map((branch) => branch.unitId)).toEqual(["c", "b"]);
  expect(asset?.branches[0]?.start).toEqual([5.95, 2.75, -5.92]);
  expect(asset?.branches[0]?.end[0]).toBeCloseTo(13.85);
  expect(asset?.branches[1]?.start).toEqual(asset?.branches[0]?.end);
  expect(asset?.branches[1]?.end).toEqual([21.75, 2.75, -5.92]);
  expect(
    highlight(scene, { unitIds: ["a", "a", "missing"], sharedAssetIds: ["internet"] }),
  ).toEqual([
    "unit:a",
    "asset-segment:internet:0",
    "asset-segment:internet:1",
    "asset-branch:internet:1:1",
    "asset-branch:internet:1:2",
  ]);
  expect(highlight(scene, { unitIds: ["b"], sharedAssetIds: [] })).toEqual(["unit:b"]);
});

test("produces the same scene after reordering units, assets and asset members", () => {
  const input: BuildingInput = {
    ...demo,
    units: demo.units.map((unit) =>
      unit.id === "1" ? { ...unit, sharedAssetIds: ["hot-water", "internet"] } : unit,
    ),
    sharedAssets: [{ id: "internet", kind: "uplink", units: ["1"] }, ...demo.sharedAssets],
  };
  const scene = buildBuildingScene(input);

  expect(scene.sharedAssets.map(({ assetId }) => assetId)).toEqual(["hot-water", "internet"]);
  expect(scene).toEqual(
    buildBuildingScene({
      ...input,
      units: input.units.toReversed(),
      sharedAssets: input.sharedAssets.toReversed().map((asset) => ({
        ...asset,
        units: asset.units.toReversed(),
      })),
    }),
  );
});

test("lights units 4 and 7 and the hot-water riser in the demo scene", () => {
  const scene = buildBuildingScene(demo);
  const ticket: HighlightSelection = { unitIds: ["7", "4"], sharedAssetIds: ["hot-water"] };
  const selection = highlight(scene, ticket);
  expect({
    bounds: scene.bounds,
    units: scene.units.map((unit) =>
      [unit.nodeId, unit.templateId, ...unit.transform.position].join(" "),
    ),
    slabs: scene.slabs.map(({ bounds }) => [bounds.min[1], bounds.max[1]].join(" to ")),
    cut: scene.cutaway.walls.filter((wall) => wall.cut).map((wall) => wall.nodeId),
    segments: scene.sharedAssets.flatMap(({ segments }) =>
      segments.map(({ start, end }) => `${start.join(",")} to ${end.join(",")}`),
    ),
    overviewTarget: scene.overviewCamera.target,
    selection,
  }).toMatchSnapshot();
});

test("builds a one-storey shell with an empty unit list", () => {
  const scene = buildBuildingScene({
    building: { id: "empty", floors: 1 },
    units: [],
    sharedAssets: [],
  });

  expect(scene.units).toEqual([]);
  expect(scene.slabs).toHaveLength(1);
  expect(scene.bounds.max).toEqual([7.7, 2.5, 0.2]);
});

test("rejects invalid dimensions, duplicate placements and inconsistent asset links", () => {
  const [unit] = demo.units;
  if (!unit) {
    throw new Error("Demo must contain a unit");
  }

  const invalidInputs: BuildingInput[] = [
    { ...demo, building: { ...demo.building, floors: 0 } },
    { ...demo, building: { ...demo.building, floors: 9 } },
    { ...demo, building: { ...demo.building, floors: 2 } },
    { ...demo, building: { ...demo.building, unitsPerFloor: 7 } },
    { ...demo, building: { ...demo.building, unitsPerFloor: 1 } },
    { ...demo, units: [...demo.units, { ...unit, id: "collision" }] },
    { ...demo, sharedAssets: [] },
    {
      ...demo,
      sharedAssets: [{ id: "hot-water", kind: "riser", units: ["1", "4", "7", "missing"] }],
    },
    { ...demo, sharedAssets: [{ id: "hot-water", kind: "riser", units: ["1", "4", "7", "7"] }] },
    {
      ...demo,
      sharedAssets: [
        ...demo.sharedAssets,
        { id: "hot-water", kind: "uplink", units: ["1", "4", "7"] },
      ],
    },
    {
      ...demo,
      units: demo.units.map((entry) =>
        entry.id === "2" ? { ...entry, sharedAssetIds: ["hot-water"] } : entry,
      ),
    },
    {
      ...demo,
      units: [...demo.units, { ...unit, id: "fraction", position: 0.5, sharedAssetIds: [] }],
    },
    {
      ...demo,
      units: [...demo.units, { ...unit, id: "half-floor", floor: 0.5, sharedAssetIds: [] }],
    },
  ];

  for (const input of invalidInputs) {
    expect(buildingInputSchema.safeParse(input).success).toBe(false);
    expect(() => buildBuildingScene(input)).toThrow();
  }
  expect(
    buildingInputSchema.safeParse({
      ...demo,
      sharedAssets: [{ id: "hot-water", kind: "other", units: ["1", "4", "7"] }],
    }).success,
  ).toBe(false);
});

test("requires different trunk columns for two risers, even when they serve different floors", () => {
  const input: BuildingInput = {
    building: { id: "two-risers", floors: 3, unitsPerFloor: 2 },
    units: [
      {
        id: "lower",
        floor: 0,
        position: 0,
        templateId: apartment,
        sharedAssetIds: ["lower-riser"],
      },
      {
        id: "upper",
        floor: 2,
        position: 0,
        templateId: apartment,
        sharedAssetIds: ["upper-riser"],
      },
    ],
    sharedAssets: [
      { id: "lower-riser", kind: "riser", units: ["lower"] },
      { id: "upper-riser", kind: "riser", units: ["upper"] },
    ],
  };
  const result = buildingInputSchema.safeParse(input);
  expect(result.error?.issues).toContainEqual({
    code: "custom",
    path: ["sharedAssets", 1],
    message: "Assets of the same kind must have different trunk columns",
  });

  const scene = buildBuildingScene({
    ...input,
    units: input.units.map((unit) => (unit.id === "upper" ? { ...unit, position: 1 } : unit)),
  });
  expect(scene.sharedAssets[1]?.segments.map(({ center }) => center)).toEqual([
    [13.5, 1.125, -5.92],
    [13.5, 3.875, -5.92],
    [13.5, 6.625, -5.92],
  ]);
});

test("rejects IDs longer than 128 characters", () => {
  expect(
    buildingInputSchema.safeParse({ ...demo, building: { ...demo.building, id: "x".repeat(128) } })
      .success,
  ).toBe(true);
  expect(
    buildingInputSchema.safeParse({ ...demo, building: { ...demo.building, id: "x".repeat(129) } })
      .success,
  ).toBe(false);
});

test("reports explicit limits for asset counts and links per unit or asset", () => {
  const asset = {
    id: "riser",
    kind: "riser",
    units: ["1"],
  } satisfies BuildingInput["sharedAssets"][number];
  const input: BuildingInput = {
    building: { id: "limits", floors: 1 },
    units: [],
    sharedAssets: [],
  };
  const overLimit = [
    {
      input: { ...input, sharedAssets: Array.from({ length: 49 }, () => asset) },
      path: ["sharedAssets"],
      maximum: 48,
    },
    {
      input: {
        ...input,
        sharedAssets: [{ ...asset, units: Array.from({ length: 49 }, () => "1") }],
      },
      path: ["sharedAssets", 0, "units"],
      maximum: 48,
    },
    {
      input: {
        ...input,
        units: [
          {
            id: "1",
            floor: 0,
            position: 0,
            templateId: apartment,
            sharedAssetIds: ["a", "b", "c", "d"],
          },
        ],
      },
      path: ["units", 0, "sharedAssetIds"],
      maximum: 3,
    },
  ];
  for (const { input: candidate, path, maximum } of overLimit) {
    const result = buildingInputSchema.safeParse(candidate);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ code: "too_big", path, maximum }),
    );
  }
});

test("sizes each position to its template and routes shared assets to each template's ports", () => {
  const input: BuildingInput = {
    building: { id: "mixed", floors: 2, unitsPerFloor: 3 },
    units: [
      { id: "a", floor: 0, position: 0, templateId: "two_room", sharedAssetIds: ["water"] },
      { id: "b", floor: 0, position: 1, templateId: "studio", sharedAssetIds: ["water"] },
      { id: "c", floor: 1, position: 1, templateId: "studio", sharedAssetIds: [] },
    ],
    sharedAssets: [{ id: "water", kind: "riser", units: ["a", "b"] }],
  };
  const scene = buildBuildingScene(input);
  const [a, b, c] = scene.units;

  // two_room 10.4 m, studio 4.6 m, then an empty position at the hero apartment's 7.9 m.
  expect(a?.bounds.max[0]).toBeCloseTo(10.2);
  expect(b?.transform.position[0]).toBeCloseTo(10.4);
  expect(b?.bounds.max[0]).toBeCloseTo(14.8);
  expect(c?.transform.position[0]).toBeCloseTo(10.4);
  expect(scene.bounds.max[0]).toBeCloseTo(22.7);
  const partyWalls = scene.cutaway.walls.filter(
    (wall) => wall.side === "party" && wall.floor === 0,
  );
  expect(partyWalls.map((wall) => wall.bounds.max[0])).toEqual([10.4, 15]);
  const riser = scene.sharedAssets[0];
  expect(riser?.segments[0]?.start[0]).toBeCloseTo(5.6);
  expect(riser?.branches[0]?.end[0]).toBeCloseTo(10.4 + 0.85);

  const mixedColumn = buildingInputSchema.safeParse({
    ...input,
    units: input.units.map((unit) =>
      unit.id === "c" ? { ...unit, templateId: "apartment" } : unit,
    ),
  });
  expect(mixedColumn.success).toBe(false);
  expect(mixedColumn.error?.issues[0]?.message).toBe("Units in one position must share a template");
});
