import { expect, test } from "bun:test";
import { demoPortfolio, parsePortfolio } from "./data";
import {
  createIndex,
  facetOptions,
  filterChips,
  highlight,
  isGuestReady,
  NO_FILTERS,
  removeChip,
  search,
  setFacet,
} from "./engine";

const index = createIndex(demoPortfolio);

function ids(query: string, filters = NO_FILTERS) {
  return Object.fromEntries(
    search(index, query, filters).map((group) => [group.kind, group.hits.map((hit) => hit.id)]),
  );
}

test("'Unit 4' finds every Unit 4 and its tickets, open ones first, but not Unit 14", () => {
  const found = ids("Unit 4");
  expect(found.unit).toEqual([
    "berlin-demo/4",
    "berlin-oderberger/4",
    "hamburg-schanze/4",
    "munich-glockenbach/4",
  ]);
  expect(found.ticket).toEqual(["T-1042", "T-1035", "T-1017", "T-1025"]);
  expect(found.city).toBeUndefined();
});

test("status Open narrows tickets and keeps only the places with an open ticket", () => {
  const found = ids("Unit 4", setFacet(NO_FILTERS, "status", ["open"]));
  expect(found.ticket).toEqual(["T-1042"]);
  expect(found.unit).toEqual(["berlin-demo/4"]);
});

test("city narrows every kind", () => {
  const found = ids("", setFacet(NO_FILTERS, "city", ["hamburg"]));
  expect(found.city).toEqual(["hamburg"]);
  expect(found.building).toEqual(["hamburg-schanze"]);
  expect(found.ticket).toEqual(["T-1030", "T-1035"]);
});

test("accents and ß fold, so 'strasse' finds Oderberger Straße", () => {
  expect(ids("oderberger strasse").building).toEqual(["berlin-oderberger"]);
  expect(ids("fraunhofer").building).toEqual(["munich-glockenbach"]);
});

test("a ticket is found by its number", () => {
  expect(ids("T-1042").ticket).toEqual(["T-1042"]);
});

test("the words a chosen hit leaves in the field find that hit again", () => {
  for (const group of search(index, "", NO_FILTERS)) {
    for (const hit of group.hits) {
      const again = search(index, hit.textValue, NO_FILTERS).flatMap((found) => found.hits);
      expect(again.map((found) => found.id)).toContain(hit.id);
    }
  }
});

test("nothing found returns no groups", () => {
  expect(search(index, "Unit 49", NO_FILTERS)).toEqual([]);
});

test("a facet counts tickets with every other facet on and its own option chosen", () => {
  const filters = setFacet(NO_FILTERS, "city", ["berlin"]);
  const status = facetOptions(index, "Unit 4", filters, "status");
  expect(status.map((option) => [option.value, option.count])).toEqual([
    ["open", 1],
    ["technician", 0],
    ["guest", 0],
    ["fixed", 2],
  ]);
  // Its own selection does not shrink its options: Berlin stays chosen, Hamburg still counts.
  const cities = facetOptions(index, "Unit 4", filters, "city");
  expect(cities.find((option) => option.value === "hamburg")?.count).toBe(1);
});

test("chips name the facet and remove only their own value", () => {
  const filters = setFacet(setFacet(NO_FILTERS, "status", ["open", "guest"]), "problem", ["leak"]);
  const chips = filterChips(index, filters);
  expect(chips.map((chip) => chip.label)).toEqual([
    "Status: Open",
    "Status: Waiting on guest",
    "Problem: Leak",
  ]);
  expect(removeChip(filters, { facet: "status", value: "open" })).toEqual({
    ...filters,
    status: ["guest"],
  });
});

function ready(id: string) {
  const unit = index.unitById.get(id);
  if (!unit) throw new Error(`No unit ${id}`);
  return isGuestReady(unit);
}

test("a unit is guest-ready until an urgent problem is open", () => {
  expect(ready("berlin-demo/4")).toBe(false);
  expect(ready("berlin-demo/5")).toBe(true);
  expect(ready("berlin-demo/9")).toBe(true);
});

test("highlight marks the matched start of each word in the original spelling", () => {
  expect(highlight("Oderberger Straße 3", "stra")).toEqual([
    { text: "Oderberger ", match: false },
    { text: "Stra", match: true },
    { text: "ße 3", match: false },
  ]);
  expect(highlight("Unit 4", "")).toEqual([{ text: "Unit 4", match: false }]);
});

test("demo data with a ticket for an unknown unit is refused at the boundary", () => {
  expect(() =>
    parsePortfolio({
      ...demoPortfolio,
      tickets: demoPortfolio.tickets.map((ticket) => ({ ...ticket, unitId: "berlin-demo/99" })),
    }),
  ).toThrow("Unknown unit");
});
