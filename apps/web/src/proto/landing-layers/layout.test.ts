import { expect, test } from "bun:test";
import { buildBuildingScene, highlight, type BuildingScene } from "@spare-key/building";
import { demoBuilding, jsonNumbers } from "./demo";
import { demoLayout } from "./layout.gen";

function digest(scene: BuildingScene) {
  const text = JSON.stringify(scene);
  return {
    skeleton: text.replace(jsonNumbers, "#"),
    values: (text.match(jsonNumbers) ?? []).map(Number),
  };
}

test("the generated layout matches the building package to the micrometre", () => {
  const generated = digest(demoLayout);
  const built = digest(buildBuildingScene(demoBuilding));
  expect(built.skeleton).toBe(generated.skeleton);
  expect(built.values).toHaveLength(generated.values.length);
  built.values.forEach((value, index) =>
    expect(value).toBeCloseTo(generated.values[index] ?? Number.NaN, 6),
  );
});

test("the story's riser serves units 1, 4 and 7 and lights a segment on every floor", () => {
  const [riser] = demoLayout.sharedAssets;
  expect(riser?.unitIds).toEqual(["1", "4", "7"]);
  expect(
    highlight(buildBuildingScene(demoBuilding), {
      unitIds: ["4", "7"],
      sharedAssetIds: ["riser-1"],
    }),
  ).toEqual([
    "unit:4",
    "unit:7",
    "asset-segment:riser-1:0",
    "asset-segment:riser-1:1",
    "asset-segment:riser-1:2",
  ]);
});
