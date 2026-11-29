import { expect, test } from "bun:test";
import { buildBuildingScene, highlight } from "@spare-key/building";
import { highlighted, layout } from "./building-layout";
import { demoBuilding, demoTicket } from "./demo-building";

test("the committed layout is what the building package produces for the demo building", () => {
  const expected = buildBuildingScene(demoBuilding);
  expect(JSON.parse(JSON.stringify(layout))).toEqual(JSON.parse(JSON.stringify(expected)));
  expect(highlighted).toEqual(highlight(expected, demoTicket));
});
