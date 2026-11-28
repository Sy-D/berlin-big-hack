import { expect, test } from "bun:test";
import { buildBuildingScene, highlight } from "@spare-key/building";
import { highlighted, layout } from "./building-layout";
import { demoBuilding, demoTicket } from "./demo-building";
import { MAP_ZOOM, SCENE_ANCHOR, mapView, sceneState, settle, timelinePosition } from "./journey";

test("the committed layout is what the building package produces for the demo building", () => {
  const expected = buildBuildingScene(demoBuilding);
  expect(JSON.parse(JSON.stringify(layout))).toEqual(JSON.parse(JSON.stringify(expected)));
  expect(highlighted).toEqual(highlight(expected, demoTicket));
  expect(highlighted).toEqual([
    "unit:4",
    "unit:7",
    "asset-segment:riser-1:0",
    "asset-segment:riser-1:1",
    "asset-segment:riser-1:2",
  ]);
});

test("the timeline follows the viewport centre from one step centre to the next", () => {
  const stepCentres = [400, 1400, 2400];
  expect(timelinePosition(stepCentres, 0)).toBe(0);
  expect(timelinePosition(stepCentres, 400)).toBe(0);
  expect(timelinePosition(stepCentres, 900)).toBe(0.5);
  expect(timelinePosition(stepCentres, 1400)).toBe(1);
  expect(timelinePosition(stepCentres, 2150)).toBe(1.75);
  expect(timelinePosition(stepCentres, 9000)).toBe(2);
});

test("the picture rests while a panel is centred and moves between panels", () => {
  expect(settle(2)).toBe(2);
  expect(settle(2.1)).toBe(2);
  expect(settle(2.5)).toBe(2.5);
  expect(settle(2.9)).toBe(3);
});

test("the story lights up in order: unit 4, then unit 7, then the riser, then the fault", () => {
  expect(sceneState(0)).toMatchObject({ unit4: 0, unit7: 0, riser: 0, gap: 0, fault: 0 });
  expect(sceneState(1)).toMatchObject({ unit4: 1, unit7: 0, riser: 0, gap: 0 });
  expect(sceneState(2)).toMatchObject({ unit4: 1, unit7: 1, riser: 1, fault: 0, clear: 0 });
  expect(sceneState(2).gap).toBeGreaterThan(3);
  expect(sceneState(4)).toMatchObject({ unit4: 0, unit7: 0, riser: 1, xray: 0 });
  expect(sceneState(4).clear).toBeGreaterThan(10);
  expect(sceneState(5)).toMatchObject({ fault: 1, faultLabel: 1 });
});

test("the map zooms around Berlin and hands over to the building", () => {
  const berlin = { x: 0.02, y: -0.13 };
  expect(mapView(0, berlin)).toEqual({ zoom: 1, shift: { x: 0, y: 0 }, opacity: 1 });
  const arrived = mapView(1, berlin);
  expect(arrived.zoom).toBe(MAP_ZOOM);
  expect(arrived.opacity).toBe(0);
  expect(arrived.shift.x).toBeCloseTo(SCENE_ANCHOR.x - berlin.x);
  expect(arrived.shift.y).toBeCloseTo(SCENE_ANCHOR.y - berlin.y);
  expect(mapView(3, berlin)).toEqual(arrived);
});
