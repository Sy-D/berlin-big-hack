import { expect, test } from "bun:test";
import { buildBuildingScene, highlight } from "@spare-key/building";
import { demoBuilding } from "./demo";
import { demoLayout } from "./layout.gen";

test("the generated layout matches the building package", () => {
  expect(buildBuildingScene(demoBuilding)).toEqual(demoLayout);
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
