import { expect, test } from "bun:test";
import { buildBuildingScene, buildingInputSchema, highlight, type BuildingInput } from "./index";

const apartment = "apartment";
const demo: BuildingInput = {
  building: { id: "demo-building", floors: 4, unitsPerFloor: 2 },
  units: Array.from({ length: 8 }, (_, index) => {
    const id = String(index + 1);
    // The illustrative placement aligns units 4 and 7 in the second column.
    const position = index < 6 ? index % 2 : 1 - (index % 2);
    return {
      id,
      floor: Math.floor(index / 2),
      position,
      templateId: apartment,
      sharedAssetIds: id === "4" || id === "7" ? ["hot-water"] : [],
    };
  }),
  sharedAssets: [{ id: "hot-water", kind: "riser", units: ["4", "7"] }],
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
  const [lower, upper] = scene.units;

  expect(scene.units).toHaveLength(2);
  expect(scene.slabs).toHaveLength(8);
  expect(lower?.transform.position).toEqual([39.5, 0, 0]);
  expect(upper?.transform.position).toEqual([39.5, 19.25, 0]);
  expect(scene.bounds.min).toEqual([-0.2, -0.25, -6.2]);
  expect(scene.bounds.max[0]).toBeCloseTo(47.2);
  expect(scene.bounds.max[1]).toBe(21.75);
  expect(scene.slabs[7]?.bounds.min[1]).toBe(19);
  expect(scene.slabs[7]?.bounds.max[1]).toBe(19.25);
  expect(upper?.camera.target).toEqual([43.25, 20.375, -3]);
  expect(scene.overviewCamera.frameWidth).toBeGreaterThan(upper?.camera.frameWidth ?? 0);
  expect(
    scene.cutaway.walls.filter((wall) => wall.floor === 0 && wall.cut).map((wall) => wall.side),
  ).toEqual(["south", "west"]);
});

test("joins one GLB-height riser segment per floor, including unserved floors", () => {
  const scene = buildBuildingScene(demo);
  const riser = scene.sharedAssets[0];

  expect(riser?.unitIds).toEqual(["4", "7"]);
  expect(riser?.segments.map(({ start, end }) => [start[1], end[1]])).toEqual([
    [-0.25, 2.5],
    [2.5, 5.25],
    [5.25, 8],
    [8, 10.75],
  ]);
  expect(riser?.segments.map(({ start, end }) => [start[0], start[2], end[0], end[2]])).toEqual(
    Array.from({ length: 4 }, () => [13.5, -5.92, 13.5, -5.92]),
  );
  expect(riser?.branches).toEqual([]);
});

test("routes shared assets to another column and lights the ticket selection", () => {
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

  expect(asset?.segments).toHaveLength(2);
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

test("produces the same demo scene after reordering input and lights units 4 and 7", () => {
  const scene = buildBuildingScene(demo);
  const selection = highlight(scene, { unitIds: ["7", "4"], sharedAssetIds: ["hot-water"] });
  expect(scene).toEqual(
    buildBuildingScene({
      ...demo,
      units: demo.units.toReversed(),
      sharedAssets: demo.sharedAssets.map((asset) => ({
        ...asset,
        units: asset.units.toReversed(),
      })),
    }),
  );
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
    { ...demo, building: { ...demo.building, floors: 3 } },
    { ...demo, building: { ...demo.building, unitsPerFloor: 7 } },
    { ...demo, building: { ...demo.building, unitsPerFloor: 1 } },
    { ...demo, units: [...demo.units, { ...unit, id: "collision" }] },
    { ...demo, units: [...demo.units, { ...unit, floor: 3, position: 0.5 }] },
    { ...demo, sharedAssets: [] },
    { ...demo, sharedAssets: [{ id: "hot-water", kind: "riser", units: ["4", "7", "missing"] }] },
    { ...demo, sharedAssets: [{ id: "hot-water", kind: "riser", units: ["4", "7", "7"] }] },
  ];

  for (const input of invalidInputs) {
    expect(buildingInputSchema.safeParse(input).success).toBe(false);
    expect(() => buildBuildingScene(input)).toThrow();
  }
  expect(
    buildingInputSchema.safeParse({
      ...demo,
      sharedAssets: [{ id: "hot-water", kind: "other", units: ["4", "7"] }],
    }).success,
  ).toBe(false);
});
