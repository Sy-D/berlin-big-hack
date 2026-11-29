import { expect, test } from "bun:test";
import { explore, type ExploreEvent, type ExploreState, initialState, trail } from "./levels";
import { nearestBuilding, nearestCity } from "./places";

function run(...events: ExploreEvent[]) {
  return events.reduce<ExploreState>(explore, initialState);
}

test("zooming out from the riser passes all five levels and stops at the globe", () => {
  const object = run({ type: "zoomIn" }, { type: "zoomIn" });
  expect(object.level).toBe("object");
  expect(explore(object, { type: "zoomIn" }).level).toBe("object");

  const levels = [object.level];
  let state = object;
  for (const _ of [1, 2, 3, 4, 5]) {
    state = explore(state, { type: "zoomOut" });
    levels.push(state.level);
  }
  expect(levels).toEqual(["object", "apartment", "building", "city", "globe", "globe"]);
});

test("zooming back in returns to the city, building, unit and fitting seen last", () => {
  const out = run(
    { type: "selectUnit", unitId: "7" },
    { type: "selectFitting", fitting: "keyBox" },
    { type: "goTo", level: "globe" },
  );
  const back = [1, 2, 3, 4].map(
    (count) =>
      Array.from({ length: count }).reduce<ExploreState>(
        (state) => explore(state, { type: "zoomIn" }),
        out,
      ).level,
  );
  expect(back).toEqual(["city", "building", "apartment", "object"]);
  expect(trail(explore(out, { type: "goTo", level: "object" })).map(({ name }) => name)).toEqual([
    "All cities",
    "Berlin",
    "Linienstraße",
    "Unit 7",
    "Key box",
  ]);
});

test("a city from the globe lands on its map and picks one of its buildings; a building pin opens it", () => {
  const vienna = run({ type: "goTo", level: "globe" }, { type: "selectCity", cityId: "vienna" });
  expect(vienna).toMatchObject({ level: "city", cityId: "vienna", buildingId: "neubaugasse" });

  const prater = explore(vienna, { type: "selectBuilding", buildingId: "praterstrasse" });
  expect(prater).toMatchObject({
    level: "building",
    cityId: "vienna",
    buildingId: "praterstrasse",
  });
  expect(trail(prater).map(({ level }) => level)).toEqual(["globe", "city", "building"]);
});

test("a unit off the riser cannot show a riser close-up", () => {
  const unit5 = run({ type: "selectUnit", unitId: "5" });
  expect(unit5.fitting).toBe("stopcock");
  expect(explore(unit5, { type: "selectFitting", fitting: "riser" })).toBe(unit5);
  expect(explore(unit5, { type: "zoomIn" })).toMatchObject({
    level: "object",
    fitting: "stopcock",
  });
  expect(run({ type: "selectUnit", unitId: "99" })).toBe(initialState);
});

test("a map zoomed in by hand finds the nearest city, and a building only when one is close", () => {
  expect(nearestCity([16.2, 48.1])).toBe("vienna");
  expect(nearestCity([11.0, 49.0])).toBe("munich");
  expect(nearestBuilding([13.4013, 52.529], 0.01)).toBe("linienstrasse");
  expect(nearestBuilding([13.3, 52.45], 0.01)).toBeUndefined();
});

test("a building picked on the city map is entered by zooming in, and any other move drops it", () => {
  const city = run({ type: "goTo", level: "city" });
  const picked = explore(city, { type: "pick", buildingId: "graefestrasse" });
  expect(picked.picked).toBe("graefestrasse");
  expect(picked.level).toBe("city");
  expect(picked.buildingId).toBe("linienstrasse");

  const entered = explore(picked, { type: "zoomIn" });
  expect(entered).toMatchObject({ level: "building", buildingId: "graefestrasse" });
  expect(entered.picked).toBeUndefined();

  expect(explore(picked, { type: "unpick" }).picked).toBeUndefined();
  expect(explore(picked, { type: "zoomOut" }).picked).toBeUndefined();
  expect(
    explore(picked, { type: "selectBuilding", buildingId: "kastanienallee" }).picked,
  ).toBeUndefined();
});

test("only a building in the city on screen can be picked", () => {
  const city = run({ type: "goTo", level: "city" });
  expect(explore(city, { type: "pick", buildingId: "neubaugasse" }).picked).toBeUndefined();
  expect(
    explore(initialState, { type: "pick", buildingId: "linienstrasse" }).picked,
  ).toBeUndefined();
});
