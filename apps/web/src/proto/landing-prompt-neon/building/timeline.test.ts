import { expect, test } from "bun:test";
import { buildBuildingScene, highlight } from "@spare-key/building";
import { highlighted, layout } from "./building-layout";
import { demoBuilding, demoTicket } from "./demo-building";
import { sceneAnchor, sceneState, settle, timelinePosition } from "./timeline";

test("the committed layout is what the building package produces for the demo building", () => {
  const expected = buildBuildingScene(demoBuilding);
  expect(JSON.parse(JSON.stringify(layout))).toEqual(JSON.parse(JSON.stringify(expected)));
  expect(highlighted).toEqual(highlight(expected, demoTicket));
});

test("the timeline follows the viewport centre from one step centre to the next", () => {
  const stepCentres = [400, 1400, 2400];
  expect(timelinePosition(stepCentres, 0)).toBe(0);
  expect(timelinePosition(stepCentres, 900)).toBe(0.5);
  expect(timelinePosition(stepCentres, 2150)).toBe(1.75);
  expect(timelinePosition(stepCentres, 9000)).toBe(2);
});

test("the picture rests while a panel is centred and moves between panels", () => {
  expect(settle(2.1)).toBe(2);
  expect(settle(2.5)).toBe(2.5);
  expect(settle(2.9)).toBe(3);
});

test("the story: both units and the riser light, then the stopcock close-up, then the overview again", () => {
  expect(sceneState(0)).toMatchObject({ unit4: 0, unit7: 0, gap: 0, fault: 0 });
  expect(sceneState(1)).toMatchObject({
    unit4: 1,
    unit7: 1,
    riser: 1,
    xray: 1,
    fault: 0,
    clear: 0,
  });
  expect(sceneState(2)).toMatchObject({ unit4: 0, unit7: 0, xray: 0, fault: 1, faultLabel: 1 });
  expect(sceneState(2).clear).toBeGreaterThan(10);
  expect(sceneState(3)).toMatchObject({ unit4: 1, unit7: 1, gap: 0, clear: 0, fault: 0, xray: 1 });
});

test("the building starts in the hero's slot, then moves right beside the panels", () => {
  const slot = { x: 0, y: 0.05 };
  expect(sceneAnchor(0, slot)).toEqual(slot);
  expect(sceneAnchor(1, slot).x).toBeGreaterThan(0.2);
  expect(sceneAnchor(3, slot)).toEqual(sceneAnchor(1, slot));
});
